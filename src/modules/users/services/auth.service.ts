import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "../../../common/prisma.ts";
import { ValidationError } from "../../../common/AppError.ts";
import { issueTokenPair, verifyRefreshToken } from "../../../common/jwt.ts";
import { emailClient } from "../../../common/integrations/EmailClient.ts";
import { getUserByEmail, getUserById, getValidVerificationToken } from "../selectors/user.selectors.ts";

const BCRYPT_ROUNDS = 12;
const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;

function generateOpaqueToken() {
  return crypto.randomBytes(32).toString("base64url");
}

export async function registerUser({
  email,
  password,
  displayName,
}: {
  email: string;
  password: string;
  displayName: string;
}) {
  const normalizedEmail = email.toLowerCase().trim();
  const existing = await getUserByEmail(normalizedEmail);
  if (existing) {
    throw new ValidationError({ email: ["A user with this email already exists"] });
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const verificationToken = generateOpaqueToken();

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: { email: normalizedEmail, passwordHash, displayName },
    });
    await tx.verificationToken.create({
      data: {
        token: verificationToken,
        type: "email_verification",
        userId: created.id,
        expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS),
      },
    });
    return created;
  });

  await emailClient.sendVerificationEmail(user.email, verificationToken);

  const tokens = issueTokenPair(user.id, user.tokenVersion);
  return { user, tokens };
}

// Returns the authenticated user only — never issues tokens directly. The
// caller (controller) decides whether to issue full tokens or an MFA-pending
// token, based on user.mfaEnabled. Keeps this function usable by both the
// password-login and Google-OAuth-login paths without duplicating the MFA
// gate (kyrios's Google login skips MFA entirely; this closes that gap).
export async function authenticateUser({ email, password }: { email: string; password: string }) {
  const user = await getUserByEmail(email);
  // No enumeration — a Google-only account (passwordHash null) fails the
  // same generic way as a wrong password, not a distinct "use Google" error.
  if (!user || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new Error("Invalid email or password");
  }
  return user;
}

export async function refreshTokens(refreshToken: string) {
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw new Error("Invalid or expired refresh token");
  }

  const user = await getUserById(payload.sub);
  if (!user || user.tokenVersion !== payload.tokenVersion) {
    throw new Error("Invalid or expired refresh token");
  }

  // Rotate: bump tokenVersion so the presented refresh token (and any
  // access token issued alongside it) becomes stale after this call.
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { tokenVersion: { increment: 1 } },
  });

  return issueTokenPair(updated.id, updated.tokenVersion);
}

export async function logoutUser(userId: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { tokenVersion: { increment: 1 } },
  });
}

export async function requestPasswordReset(email: string) {
  const user = await getUserByEmail(email);
  if (!user) return; // no enumeration — controller always returns the same generic message

  const token = generateOpaqueToken();
  await prisma.verificationToken.create({
    data: {
      token,
      type: "password_reset",
      userId: user.id,
      expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
    },
  });
  await emailClient.sendPasswordResetEmail(user.email, token);
}

export async function resetPassword(token: string, newPassword: string) {
  const verificationToken = await getValidVerificationToken(token, "password_reset");
  if (!verificationToken) {
    throw new Error("Invalid or expired reset token");
  }

  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

  const user = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: verificationToken.userId },
      // Bump tokenVersion on password change — invalidates every existing
      // session, closing a gap estore's Django implementation leaves open.
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
    await tx.verificationToken.update({
      where: { id: verificationToken.id },
      data: { isUsed: true, usedAt: new Date() },
    });
    return updated;
  });

  await emailClient.sendPasswordChangedEmail(user.email);
}

export async function verifyEmailToken(token: string) {
  const verificationToken = await getValidVerificationToken(token, "email_verification");
  if (!verificationToken) {
    throw new Error("Invalid or expired verification token");
  }

  const user = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: verificationToken.userId },
      data: { emailVerified: true, emailVerifiedAt: new Date() },
    });
    await tx.verificationToken.update({
      where: { id: verificationToken.id },
      data: { isUsed: true, usedAt: new Date() },
    });
    return updated;
  });

  return user;
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const user = await getUserById(userId);
  if (!user) throw new Error("Current password is incorrect");
  if (!user.passwordHash) {
    throw new Error('This account has no password yet — use "Forgot password" to set one first.');
  }
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw new Error("Current password is incorrect");
  }

  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await prisma.user.update({
    where: { id: userId },
    // Bump tokenVersion — the session used to make this request becomes
    // stale too, so the client must log in again with the new password.
    data: { passwordHash, tokenVersion: { increment: 1 } },
  });
  await emailClient.sendPasswordChangedEmail(user.email);
}

// Real deletion (not kyrios's anonymize-and-deactivate soft delete) — myUpskill
// has no financial/legal records to retain, so a genuine delete is simpler and
// more privacy-respecting. VerificationToken rows cascade via the FK.
export async function deleteAccount(userId: string, password: string) {
  const user = await getUserById(userId);
  if (!user) throw new Error("Current password is incorrect");
  if (!user.passwordHash) {
    throw new Error('This account has no password yet — use "Forgot password" to set one first.');
  }
  if (!(await bcrypt.compare(password, user.passwordHash))) {
    throw new Error("Current password is incorrect");
  }
  await prisma.user.delete({ where: { id: userId } });
}

export async function resendVerification(email: string): Promise<"sent" | "already_verified" | "not_found"> {
  const user = await getUserByEmail(email);
  if (!user) return "not_found";
  if (user.emailVerified) return "already_verified";

  const token = generateOpaqueToken();
  await prisma.verificationToken.create({
    data: {
      token,
      type: "email_verification",
      userId: user.id,
      expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS),
    },
  });
  await emailClient.sendVerificationEmail(user.email, token);
  return "sent";
}
