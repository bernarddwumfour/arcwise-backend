import { Router } from "express";
import { jwtRequired } from "../../common/middleware/auth.middleware.ts";
import {
  signup,
  login,
  refresh,
  logout,
  forgotPassword,
  resetPasswordController,
  verifyEmail,
  resendVerificationController,
} from "./controllers/auth.controller.ts";
import {
  getProfile,
  updateProfileController,
  updateAvatarController,
  resetAvatarController,
  changePasswordController,
  deleteAccountController,
} from "./controllers/profile.controller.ts";
import {
  setupMfaController,
  verifyMfaSetupController,
  disableMfaController,
  regenerateBackupCodesController,
  getMfaStatusController,
  sendMfaLoginEmailCodeController,
  verifyMfaLoginController,
} from "./controllers/mfa.controller.ts";
import { googleLoginController } from "./controllers/oauth.controller.ts";

export const usersRouter = Router();

usersRouter.post("/register", signup);
usersRouter.post("/login", login);
usersRouter.post("/refresh-token", refresh);
usersRouter.post("/logout", jwtRequired, logout);

usersRouter.post("/google", googleLoginController);

usersRouter.post("/password-reset/request", forgotPassword);
usersRouter.post("/password-reset/confirm", resetPasswordController);

usersRouter.get("/verify-email/:token", verifyEmail);
usersRouter.post("/resend-verification", resendVerificationController);

usersRouter.get("/profile", jwtRequired, getProfile);
usersRouter.patch("/profile", jwtRequired, updateProfileController);
usersRouter.post("/profile/avatar", jwtRequired, updateAvatarController);
usersRouter.delete("/profile/avatar", jwtRequired, resetAvatarController);
usersRouter.post("/profile/change-password", jwtRequired, changePasswordController);
usersRouter.delete("/profile", jwtRequired, deleteAccountController);

// MFA — setup/verify/disable/status/regenerate require an authenticated
// session; verify-login/send-email-code are pre-auth (gated by the signed
// mfaPendingToken issued from login, not a raw user id).
usersRouter.post("/mfa/setup", jwtRequired, setupMfaController);
usersRouter.post("/mfa/verify", jwtRequired, verifyMfaSetupController);
usersRouter.post("/mfa/disable", jwtRequired, disableMfaController);
usersRouter.post("/mfa/backup-codes/regenerate", jwtRequired, regenerateBackupCodesController);
usersRouter.get("/mfa/status", jwtRequired, getMfaStatusController);
usersRouter.post("/mfa/send-email-code", sendMfaLoginEmailCodeController);
usersRouter.post("/mfa/verify-login", verifyMfaLoginController);
