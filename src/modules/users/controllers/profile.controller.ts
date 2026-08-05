import type { Request, Response } from "express";
import { ApiResponse } from "../../../common/ApiResponse.ts";
import { logger } from "../../../common/logger.ts";
import { ValidationError } from "../../../common/AppError.ts";
import {
  validateUpdateProfile,
  validateUpdateAvatar,
  validateChangePassword,
  validateDeleteAccount,
  serializeUser,
} from "../schemas/auth.schemas.ts";
import { getUserById } from "../selectors/user.selectors.ts";
import { updateProfile, updateAvatarConfig, resetAvatarConfig } from "../services/user.service.ts";
import { changePassword, deleteAccount } from "../services/auth.service.ts";

export async function getProfile(req: Request, res: Response) {
  try {
    const user = await getUserById(req.user!.id);
    if (!user) return ApiResponse.notFound(res, "User not found");
    return ApiResponse.success(res, { data: serializeUser(user) });
  } catch (err) {
    logger.error({ err }, "Get profile error");
    return ApiResponse.serverError(res);
  }
}

export async function updateProfileController(req: Request, res: Response) {
  try {
    const data = validateUpdateProfile(req.body);
    const user = await updateProfile(req.user!.id, data);
    return ApiResponse.success(res, {
      data: serializeUser(user),
      message: "Profile updated successfully",
    });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    logger.error({ err }, "Update profile error");
    return ApiResponse.serverError(res);
  }
}

export async function updateAvatarController(req: Request, res: Response) {
  try {
    const { avatarConfig } = validateUpdateAvatar(req.body);
    const user = await updateAvatarConfig(req.user!.id, avatarConfig);
    return ApiResponse.success(res, {
      data: serializeUser(user),
      message: "Avatar updated successfully",
    });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    logger.error({ err }, "Update avatar error");
    return ApiResponse.serverError(res);
  }
}

export async function resetAvatarController(req: Request, res: Response) {
  try {
    const user = await resetAvatarConfig(req.user!.id);
    return ApiResponse.success(res, { data: serializeUser(user), message: "Avatar reset to default" });
  } catch (err) {
    logger.error({ err }, "Reset avatar error");
    return ApiResponse.serverError(res);
  }
}

export async function changePasswordController(req: Request, res: Response) {
  try {
    const { currentPassword, newPassword } = validateChangePassword(req.body);
    await changePassword(req.user!.id, currentPassword, newPassword);
    return ApiResponse.success(res, { message: "Password changed successfully. Please log in again." });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    if (err instanceof Error && err.message === "Current password is incorrect") {
      return ApiResponse.unauthorized(res, err.message);
    }
    if (err instanceof Error && err.message.startsWith("This account has no password")) {
      return ApiResponse.badRequest(res, err.message);
    }
    logger.error({ err }, "Change password error");
    return ApiResponse.serverError(res);
  }
}

export async function deleteAccountController(req: Request, res: Response) {
  try {
    const { password } = validateDeleteAccount(req.body);
    await deleteAccount(req.user!.id, password);
    return ApiResponse.success(res, { message: "Account deleted" });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    if (err instanceof Error && err.message === "Current password is incorrect") {
      return ApiResponse.unauthorized(res, err.message);
    }
    if (err instanceof Error && err.message.startsWith("This account has no password")) {
      return ApiResponse.badRequest(res, err.message);
    }
    logger.error({ err }, "Delete account error");
    return ApiResponse.serverError(res);
  }
}
