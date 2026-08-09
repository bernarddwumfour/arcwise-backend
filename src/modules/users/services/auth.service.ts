import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "../../../common/prisma.ts";
import { logger } from "../../../common/logger.ts";
import { ValidationError } from "../../../common/AppError.ts";
import { issueTokenPair, verifyRefreshToken } from "../../../common/jwt.ts";
import { emailClient } from "../../../common/integrations/EmailClient.ts";
import { getUserByEmail, getUserById, getValidVerificationToken } from "../selectors/user.selectors.ts";

// Exported so adminSeed.ts hashes ADMIN_PASSWORDS entries at the same cost
// as every other password in the app.
export const BCRYPT_ROUNDS = 12;
const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
// Same thresholds as the MFA lockout in mfa.service.ts, applied here to
// password login itself — a rate limiter alone only bounds one IP; this
// bounds brute-forcing one specific account regardless of source.
const LOGIN_LOCKOUT_THRESHOLD = 5;
const LOGIN_LOCKOUT_DURATION_MS = 15 * 60 * 1000;

function generateOpaqueToken() {
  return crypto.randomBytes(32).toString("base64url");
}

// Every call site below writes a DB row (new user, reset token, password
// change) BEFORE sending the related email. Letting a slow/down email
// provider fail the request afterward would leave that row committed while
// the caller sees a 500 — e.g. a real account exists but signup "failed",
// and re-registering with the same email then fails as a duplicate. The
// write's success is what the response should reflect, not delivery.
async function sendEmailBestEffort(send: () => Promise<void>, context: string) {
  try {
    await send();
  } catch (err) {
    logger.error({ err }, `Failed to send ${context} email`);
  }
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

  await sendEmailBestEffort(
    () => emailClient.sendVerificationEmail(user.email, verificationToken),
    "verification",
  );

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

  if (user && user.loginLockedUntil && user.loginLockedUntil > new Date()) {
    throw new Error("Too many failed attempts. Try again later.");
  }

  // No enumeration — a Google-only account (passwordHash null) fails the
  // same generic way as a wrong password, not a distinct "use Google" error.
  if (!user || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    if (user) {
      const attempts = user.loginFailedAttempts + 1;
      const locked = attempts >= LOGIN_LOCKOUT_THRESHOLD;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          loginFailedAttempts: locked ? 0 : attempts,
          loginLockedUntil: locked ? new Date(Date.now() + LOGIN_LOCKOUT_DURATION_MS) : null,
        },
      });
      if (locked) throw new Error("Too many failed attempts. Try again later.");
    }
    throw new Error("Invalid email or password");
  }

  if (user.loginFailedAttempts > 0 || user.loginLockedUntil) {
    await prisma.user.update({
      where: { id: user.id },
      data: { loginFailedAttempts: 0, loginLockedUntil: null },
    });
  }
  return user;
}

// Reassigns a guest's reading path(s) to a real account on signup/login. The
// claim token IS the guest's own refresh token — no new token type needed,
// it's already 7-day-lived and verified via the existing verifyRefreshToken.
// Never throws: a missing/expired/foreign/already-claimed token must never
// block a real signup or login, it's simply a no-op transfer that didn't
// happen. Uses deleteMany (not delete) so a concurrent double-claim attempt
// (e.g. two tabs) can't throw a P2025 on the second call — it just matches
// zero rows.
export async function claimGuestReadingPaths(claimToken: string | undefined, targetUserId: string) {
  if (!claimToken) return;
  try {
    const payload = verifyRefreshToken(claimToken);
    if (payload.sub === targetUserId) return;
    const guest = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!guest || !guest.isGuest || guest.tokenVersion !== payload.tokenVersion) return;
    await prisma.$transaction(async (tx) => {
      await tx.readingPath.updateMany({
        where: { userId: guest.id },
        data: { userId: targetUserId },
      });
      await tx.user.deleteMany({ where: { id: guest.id, isGuest: true } });
    });
  } catch (err) {
    logger.warn({ err }, "Guest claim skipped");
  }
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
  await sendEmailBestEffort(() => emailClient.sendPasswordResetEmail(user.email, token), "password reset");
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

  await sendEmailBestEffort(() => emailClient.sendPasswordChangedEmail(user.email), "password changed");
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
  await sendEmailBestEffort(() => emailClient.sendPasswordChangedEmail(user.email), "password changed");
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
  await sendEmailBestEffort(() => emailClient.sendVerificationEmail(user.email, token), "verification");
  return "sent";
}
