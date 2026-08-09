import { z } from "zod";
import { ValidationError } from "../../../common/AppError.ts";
import type { User } from "../../../../generated/prisma/client.ts";

// Mirrors estore's password-strength rule (BACKEND-RULES.main.md-derived):
// min 8 chars, upper+lower+digit+special. Common-password / similar-to-email
// checks are skipped here — not essential for a personal learning app.
// Exported so adminSeed.ts can validate ADMIN_PASSWORDS entries against the
// exact same rule real signups use.
export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .regex(/[A-Z]/, "Password must contain an uppercase letter")
  .regex(/[a-z]/, "Password must contain a lowercase letter")
  .regex(/\d/, "Password must contain a digit")
  .regex(/[!@#$%^&*(),.?":{}|<>]/, "Password must contain a special character");

const signupSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: passwordSchema,
  displayName: z.string().min(2, "Name must be at least 2 characters"),
  // The signed-out visitor's guest refresh token, if they started a reading
  // path before signing up — see claimGuestReadingPaths in auth.service.ts.
  claimToken: z.string().optional(),
});

const loginSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(1, "Password is required"),
  claimToken: z.string().optional(),
});

const forgotPasswordSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
});

const resetPasswordSchema = z.object({
  token: z.string().min(1, "Token is required"),
  password: passwordSchema,
});

const resendVerificationSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
});

const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1, "refreshToken is required"),
});

const updateProfileSchema = z.object({
  displayName: z.string().min(2, "Name must be at least 2 characters").optional(),
  timezone: z.string().min(1).optional(),
  generalDailyReadingMinutes: z.number().int().min(15).max(1440).optional(),
  generalReadingDays: z
    .array(
      z.enum([
        "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
      ]),
    )
    .min(1)
    .max(7)
    .optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: passwordSchema,
});

const deleteAccountSchema = z.object({
  password: z.string().min(1, "Password is required"),
  confirmation: z.literal("DELETE", { message: 'Type "DELETE" to confirm account deletion' }),
});

const updateAvatarSchema = z.object({
  avatarConfig: z.record(z.string(), z.string()),
});

function parseOrThrow<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const errors: Record<string, string[]> = {};
    for (const issue of result.error.issues) {
      const field = issue.path.join(".") || "_root";
      (errors[field] ??= []).push(issue.message);
    }
    throw new ValidationError(errors);
  }
  return result.data;
}

export const validateSignup = (data: unknown) => parseOrThrow(signupSchema, data);
export const validateLogin = (data: unknown) => parseOrThrow(loginSchema, data);
export const validateForgotPassword = (data: unknown) => parseOrThrow(forgotPasswordSchema, data);
export const validateResetPassword = (data: unknown) => parseOrThrow(resetPasswordSchema, data);
export const validateResendVerification = (data: unknown) => parseOrThrow(resendVerificationSchema, data);
export const validateRefreshToken = (data: unknown) => parseOrThrow(refreshTokenSchema, data);
export const validateUpdateProfile = (data: unknown) => parseOrThrow(updateProfileSchema, data);
export const validateChangePassword = (data: unknown) => parseOrThrow(changePasswordSchema, data);
export const validateDeleteAccount = (data: unknown) => parseOrThrow(deleteAccountSchema, data);
export const validateUpdateAvatar = (data: unknown) => parseOrThrow(updateAvatarSchema, data);

export function serializeUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    timezone: user.timezone,
    generalDailyReadingMinutes: user.generalDailyReadingMinutes,
    generalReadingDays: user.generalReadingDays,
    isStaff: user.isStaff,
    isAdmin: user.isAdmin,
    isGuest: user.isGuest,
    avatarConfig: (user.avatarConfig as Record<string, string>) ?? {},
    hasPassword: user.passwordHash !== null,
    mfaEnabled: user.mfaEnabled,
    mfaMethod: user.mfaMethod,
    emailVerified: user.emailVerified,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
    currentStreak: user.currentStreak,
    longestStreak: user.longestStreak,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
