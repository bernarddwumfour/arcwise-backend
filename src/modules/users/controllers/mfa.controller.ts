import type { Request, Response } from "express";
import { ApiResponse } from "../../../common/ApiResponse.ts";
import { logger } from "../../../common/logger.ts";
import { ValidationError } from "../../../common/AppError.ts";
import { verifyMfaPendingToken } from "../../../common/jwt.ts";
import {
  validateMfaSetup,
  validateMfaCode,
  validateMfaPassword,
  validateMfaVerifyLogin,
  validateMfaSendEmailCode,
} from "../schemas/mfa.schemas.ts";
import { serializeUser } from "../schemas/auth.schemas.ts";
import {
  setupMfa,
  verifyMfaSetup,
  disableMfa,
  regenerateBackupCodes,
  getMfaStatus,
  sendMfaLoginEmailCode,
  verifyMfaLogin,
} from "../services/mfa.service.ts";

export async function setupMfaController(req: Request, res: Response) {
  try {
    const { method } = validateMfaSetup(req.body);
    const result = await setupMfa(req.user!.id, method);
    return ApiResponse.success(res, { data: result, message: "MFA setup initiated" });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    logger.error({ err }, "MFA setup error");
    return ApiResponse.serverError(res);
  }
}

export async function verifyMfaSetupController(req: Request, res: Response) {
  try {
    const { code } = validateMfaCode(req.body);
    const result = await verifyMfaSetup(req.user!.id, code);
    return ApiResponse.success(res, { data: result, message: "MFA enabled successfully" });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    if (err instanceof Error && (err.message === "Invalid verification code" || err.message === "Invalid or expired verification code" || err.message === "MFA not initialized")) {
      return ApiResponse.badRequest(res, err.message);
    }
    logger.error({ err }, "MFA verify setup error");
    return ApiResponse.serverError(res);
  }
}

export async function disableMfaController(req: Request, res: Response) {
  try {
    const { password } = validateMfaPassword(req.body);
    await disableMfa(req.user!.id, password);
    return ApiResponse.success(res, { message: "MFA disabled successfully" });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    if (err instanceof Error && err.message === "Invalid password") return ApiResponse.unauthorized(res, err.message);
    logger.error({ err }, "MFA disable error");
    return ApiResponse.serverError(res);
  }
}

export async function regenerateBackupCodesController(req: Request, res: Response) {
  try {
    const { password } = validateMfaPassword(req.body);
    const backupCodes = await regenerateBackupCodes(req.user!.id, password);
    return ApiResponse.success(res, { data: { backupCodes }, message: "Backup codes regenerated" });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    if (err instanceof Error && err.message === "Invalid password") return ApiResponse.unauthorized(res, err.message);
    if (err instanceof Error && err.message === "Backup codes require app-based MFA") return ApiResponse.badRequest(res, err.message);
    logger.error({ err }, "MFA regenerate backup codes error");
    return ApiResponse.serverError(res);
  }
}

export async function getMfaStatusController(req: Request, res: Response) {
  try {
    const status = await getMfaStatus(req.user!.id);
    return ApiResponse.success(res, { data: status });
  } catch (err) {
    logger.error({ err }, "MFA status error");
    return ApiResponse.serverError(res);
  }
}

export async function sendMfaLoginEmailCodeController(req: Request, res: Response) {
  try {
    const { mfaPendingToken } = validateMfaSendEmailCode(req.body);
    const payload = verifyMfaPendingToken(mfaPendingToken);
    await sendMfaLoginEmailCode(payload.sub);
    return ApiResponse.success(res, { message: "Verification code sent to your email" });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    if (err instanceof Error && err.message === "Email MFA not enabled for this user") {
      return ApiResponse.badRequest(res, err.message);
    }
    // Includes jwt verify failures (expired/invalid mfaPendingToken)
    return ApiResponse.unauthorized(res, "Invalid or expired MFA session — please log in again");
  }
}

export async function verifyMfaLoginController(req: Request, res: Response) {
  try {
    const { mfaPendingToken, code } = validateMfaVerifyLogin(req.body);
    let userId: string;
    try {
      userId = verifyMfaPendingToken(mfaPendingToken).sub;
    } catch {
      return ApiResponse.unauthorized(res, "Invalid or expired MFA session — please log in again");
    }

    const { user, tokens } = await verifyMfaLogin(userId, code);
    return ApiResponse.success(res, {
      data: { user: serializeUser(user), tokens },
      message: "MFA verification successful",
    });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    if (err instanceof Error && (err.message === "Invalid MFA code" || err.message === "Too many failed attempts. Try again later.")) {
      return ApiResponse.unauthorized(res, err.message);
    }
    logger.error({ err }, "MFA verify login error");
    return ApiResponse.serverError(res);
  }
}
