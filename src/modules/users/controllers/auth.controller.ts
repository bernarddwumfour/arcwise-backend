import type { Request, Response } from "express";
import { ApiResponse } from "../../../common/ApiResponse.ts";
import { logger } from "../../../common/logger.ts";
import { ValidationError, ProviderError } from "../../../common/AppError.ts";
import { issueTokenPair, issueMfaPendingToken } from "../../../common/jwt.ts";
import {
  validateSignup,
  validateLogin,
  validateForgotPassword,
  validateResetPassword,
  validateResendVerification,
  validateRefreshToken,
  serializeUser,
} from "../schemas/auth.schemas.ts";
import {
  registerUser,
  authenticateUser,
  refreshTokens,
  logoutUser,
  requestPasswordReset,
  resetPassword,
  verifyEmailToken,
  resendVerification,
  claimGuestReadingPaths,
} from "../services/auth.service.ts";
import type { User } from "../../../../generated/prisma/client.ts";

// Shared by password login and Google OAuth login (auth.controller.ts /
// oauth.controller.ts) so both go through the same MFA gate — kyrios's
// Google login bypasses MFA entirely, which this closes.
export function buildLoginResponseData(user: User) {
  if (user.mfaEnabled) {
    return {
      requiresMfa: true as const,
      mfaPendingToken: issueMfaPendingToken(user.id),
      mfaMethod: user.mfaMethod,
    };
  }
  return { user: serializeUser(user), tokens: issueTokenPair(user.id, user.tokenVersion) };
}

export async function signup(req: Request, res: Response) {
  try {
    const data = validateSignup(req.body);
    const { user, tokens } = await registerUser(data);
    await claimGuestReadingPaths(data.claimToken, user.id);
    return ApiResponse.created(res, {
      data: { user: serializeUser(user), tokens },
      message: "Registration successful",
    });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    logger.error({ err }, "Signup error");
    return ApiResponse.serverError(res);
  }
}

export async function login(req: Request, res: Response) {
  try {
    const data = validateLogin(req.body);
    const user = await authenticateUser(data);
    await claimGuestReadingPaths(data.claimToken, user.id);
    const responseData = buildLoginResponseData(user);
    return ApiResponse.success(res, {
      data: responseData,
      message: "requiresMfa" in responseData ? "MFA verification required" : "Login successful",
    });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    if (
      err instanceof Error &&
      (err.message === "Invalid email or password" ||
        err.message === "Too many failed attempts. Try again later.")
    ) {
      return ApiResponse.unauthorized(res, err.message);
    }
    logger.error({ err }, "Login error");
    return ApiResponse.serverError(res);
  }
}

export async function refresh(req: Request, res: Response) {
  try {
    const { refreshToken } = validateRefreshToken(req.body);
    const tokens = await refreshTokens(refreshToken);
    return ApiResponse.success(res, { data: tokens, message: "Tokens refreshed successfully" });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    if (err instanceof Error && err.message === "Invalid or expired refresh token") {
      return ApiResponse.unauthorized(res, err.message);
    }
    logger.error({ err }, "Refresh token error");
    return ApiResponse.serverError(res);
  }
}

export async function logout(req: Request, res: Response) {
  try {
    await logoutUser(req.user!.id);
    return ApiResponse.success(res, { message: "Logged out successfully" });
  } catch (err) {
    logger.error({ err }, "Logout error");
    return ApiResponse.serverError(res);
  }
}

export async function forgotPassword(req: Request, res: Response) {
  try {
    const { email } = validateForgotPassword(req.body);
    await requestPasswordReset(email);
    return ApiResponse.success(res, {
      message: "If your email exists, you will receive a reset link shortly",
    });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    if (err instanceof ProviderError) return ApiResponse.serverError(res, err.message);
    logger.error({ err }, "Forgot password error");
    return ApiResponse.serverError(res);
  }
}

export async function resetPasswordController(req: Request, res: Response) {
  try {
    const { token, password } = validateResetPassword(req.body);
    await resetPassword(token, password);
    return ApiResponse.success(res, { message: "Password reset successful" });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    if (err instanceof Error && err.message === "Invalid or expired reset token") {
      return ApiResponse.badRequest(res, err.message);
    }
    logger.error({ err }, "Reset password error");
    return ApiResponse.serverError(res);
  }
}

export async function verifyEmail(req: Request, res: Response) {
  try {
    const token = String(req.params.token);
    const user = await verifyEmailToken(token);
    return ApiResponse.success(res, {
      data: {
        email: user.email,
        emailVerified: user.emailVerified,
        emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
      },
      message: "Email verified successfully",
    });
  } catch (err) {
    if (err instanceof Error && err.message === "Invalid or expired verification token") {
      return ApiResponse.badRequest(res, err.message);
    }
    logger.error({ err }, "Verify email error");
    return ApiResponse.serverError(res);
  }
}

const RESEND_MESSAGES = {
  sent: "If your email exists and is not verified, you will receive a verification email shortly",
  already_verified: "Email is already verified",
  not_found: "If your email exists and is not verified, you will receive a verification email shortly",
} as const;

export async function resendVerificationController(req: Request, res: Response) {
  try {
    const { email } = validateResendVerification(req.body);
    const result = await resendVerification(email);
    return ApiResponse.success(res, { message: RESEND_MESSAGES[result] });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    if (err instanceof ProviderError) return ApiResponse.serverError(res, err.message);
    logger.error({ err }, "Resend verification error");
    return ApiResponse.serverError(res);
  }
}
