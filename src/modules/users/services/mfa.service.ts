import { authenticator } from "otplib";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "../../../common/prisma.ts";
import { emailClient } from "../../../common/integrations/EmailClient.ts";
import { issueTokenPair } from "../../../common/jwt.ts";
import { getUserById } from "../selectors/user.selectors.ts";
import type { MfaMethod } from "../../../../generated/prisma/client.ts";

// ±1 step (30s) tolerance for clock drift — kyrios uses a strict window of 0,
// which is needlessly brittle for real-world authenticator apps.
authenticator.options = { window: 1 };

const BACKUP_CODE_COUNT = 8;
const MFA_LOCKOUT_THRESHOLD = 5;
const MFA_LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const EMAIL_CODE_TTL_MS = 5 * 60 * 1000;
const OTP_ISSUER = "myUpskill";

// Short-lived MFA email codes live in memory rather than a DB/Redis store —
// no Redis dependency (BACKEND-RULES.md §13), and losing one on a rare
// server restart just means the user requests a fresh code. Single-instance
// deployment only, which matches this project's actual scale.
type EmailCodePurpose = "setup" | "login";
const emailCodeStore = new Map<string, { codeHash: string; expiresAt: number }>();

function sha256(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function emailCodeKey(userId: string, purpose: EmailCodePurpose) {
  return `${userId}:${purpose}`;
}

function generateSixDigitCode() {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
}

function storeEmailCode(userId: string, purpose: EmailCodePurpose, code: string) {
  emailCodeStore.set(emailCodeKey(userId, purpose), { codeHash: sha256(code), expiresAt: Date.now() + EMAIL_CODE_TTL_MS });
}

function consumeEmailCode(userId: string, purpose: EmailCodePurpose, code: string): boolean {
  const key = emailCodeKey(userId, purpose);
  const entry = emailCodeStore.get(key);
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    emailCodeStore.delete(key);
    return false;
  }
  const matches = entry.codeHash === sha256(code);
  if (matches) emailCodeStore.delete(key); // single-use
  return matches;
}

// SHA-256, not bcrypt — backup codes are already high-entropy (32 random
// bits) and single-use, so a fast deterministic hash is standard practice
// here (lets us look up a match by direct membership instead of an N-way
// bcrypt.compare loop). kyrios stores these in plaintext; this fixes that.
function generateBackupCodes(count = BACKUP_CODE_COUNT) {
  return Array.from({ length: count }, () => crypto.randomBytes(4).toString("hex").toUpperCase());
}

function hashBackupCode(code: string) {
  return sha256(code.toUpperCase());
}

export async function setupMfa(userId: string, method: MfaMethod) {
  const user = await getUserById(userId);
  if (!user) throw new Error("User not found");

  if (method === "app") {
    const secret = authenticator.generateSecret();
    await prisma.user.update({ where: { id: userId }, data: { mfaSecret: secret, mfaMethod: "app" } });
    return { method, secret, otpUri: authenticator.keyuri(user.email, OTP_ISSUER, secret) };
  }

  const code = generateSixDigitCode();
  storeEmailCode(userId, "setup", code);
  await prisma.user.update({ where: { id: userId }, data: { mfaMethod: "email" } });
  await emailClient.sendMfaSetupCode(user.email, code);
  return { method };
}

export async function verifyMfaSetup(userId: string, code: string) {
  const user = await getUserById(userId);
  if (!user) throw new Error("User not found");
  if (!user.mfaMethod) throw new Error("MFA not initialized");

  if (user.mfaMethod === "app") {
    if (!user.mfaSecret || !authenticator.verify({ token: code, secret: user.mfaSecret })) {
      throw new Error("Invalid verification code");
    }
    const backupCodes = generateBackupCodes();
    await prisma.user.update({
      where: { id: userId },
      data: { mfaEnabled: true, mfaBackupCodeHashes: backupCodes.map(hashBackupCode) },
    });
    return { backupCodes };
  }

  if (!consumeEmailCode(userId, "setup", code)) {
    throw new Error("Invalid or expired verification code");
  }
  await prisma.user.update({ where: { id: userId }, data: { mfaEnabled: true, mfaEmailVerified: true } });
  return { backupCodes: null };
}

async function requirePasswordMatch(userId: string, password: string) {
  const user = await getUserById(userId);
  if (!user || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new Error("Invalid password");
  }
  return user;
}

export async function disableMfa(userId: string, password: string) {
  await requirePasswordMatch(userId, password);
  await prisma.user.update({
    where: { id: userId },
    data: {
      mfaEnabled: false,
      mfaMethod: null,
      mfaSecret: null,
      mfaEmailVerified: false,
      mfaBackupCodeHashes: [],
      mfaFailedAttempts: 0,
      mfaLockedUntil: null,
    },
  });
}

export async function regenerateBackupCodes(userId: string, password: string) {
  const user = await requirePasswordMatch(userId, password);
  if (!user.mfaEnabled || user.mfaMethod !== "app") {
    throw new Error("Backup codes require app-based MFA");
  }
  const backupCodes = generateBackupCodes();
  await prisma.user.update({ where: { id: userId }, data: { mfaBackupCodeHashes: backupCodes.map(hashBackupCode) } });
  return backupCodes;
}

export async function getMfaStatus(userId: string) {
  const user = await getUserById(userId);
  if (!user) throw new Error("User not found");
  return {
    mfaEnabled: user.mfaEnabled,
    mfaMethod: user.mfaMethod,
    mfaEmailVerified: user.mfaMethod === "email" ? user.mfaEmailVerified : null,
  };
}

export async function sendMfaLoginEmailCode(userId: string) {
  const user = await getUserById(userId);
  if (!user) throw new Error("User not found");
  if (!user.mfaEnabled || user.mfaMethod !== "email") throw new Error("Email MFA not enabled for this user");
  const code = generateSixDigitCode();
  storeEmailCode(userId, "login", code);
  await emailClient.sendMfaLoginCode(user.email, code);
}

export async function verifyMfaLogin(userId: string, code: string) {
  const user = await getUserById(userId);
  if (!user || !user.mfaEnabled) throw new Error("Invalid MFA code");

  if (user.mfaLockedUntil && user.mfaLockedUntil > new Date()) {
    throw new Error("Too many failed attempts. Try again later.");
  }

  let verified = false;
  let consumedBackupCodeHash: string | null = null;

  if (user.mfaMethod === "app" && user.mfaSecret) {
    verified = authenticator.verify({ token: code, secret: user.mfaSecret });
  } else if (user.mfaMethod === "email") {
    verified = consumeEmailCode(userId, "login", code);
  }

  // Backup code fallback — works for either method, single-use.
  if (!verified) {
    const inputHash = hashBackupCode(code);
    if (user.mfaBackupCodeHashes.includes(inputHash)) {
      verified = true;
      consumedBackupCodeHash = inputHash;
    }
  }

  if (!verified) {
    const attempts = user.mfaFailedAttempts + 1;
    const locked = attempts >= MFA_LOCKOUT_THRESHOLD;
    await prisma.user.update({
      where: { id: userId },
      data: {
        mfaFailedAttempts: locked ? 0 : attempts,
        mfaLockedUntil: locked ? new Date(Date.now() + MFA_LOCKOUT_DURATION_MS) : null,
      },
    });
    throw new Error(locked ? "Too many failed attempts. Try again later." : "Invalid MFA code");
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      mfaFailedAttempts: 0,
      mfaLockedUntil: null,
      ...(consumedBackupCodeHash
        ? { mfaBackupCodeHashes: user.mfaBackupCodeHashes.filter((h) => h !== consumedBackupCodeHash) }
        : {}),
    },
  });

  const tokens = issueTokenPair(updated.id, updated.tokenVersion);
  return { user: updated, tokens };
}
