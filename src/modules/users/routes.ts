import { Router } from "express";
import {
  jwtRequired,
  registeredUserRequired,
} from "../../common/middleware/auth.middleware.ts";
import { loginLimiter, registerLimiter, emailActionLimiter } from "../../common/middleware/rateLimiters.ts";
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

usersRouter.post("/register", registerLimiter, signup);
usersRouter.post("/login", loginLimiter, login);
usersRouter.post("/refresh-token", refresh);
usersRouter.post("/logout", jwtRequired, logout);

usersRouter.post("/google", googleLoginController);

usersRouter.post("/password-reset/request", emailActionLimiter, forgotPassword);
usersRouter.post("/password-reset/confirm", resetPasswordController);

usersRouter.get("/verify-email/:token", verifyEmail);
usersRouter.post("/resend-verification", emailActionLimiter, resendVerificationController);

usersRouter.get("/profile", jwtRequired, registeredUserRequired, getProfile);
usersRouter.patch("/profile", jwtRequired, registeredUserRequired, updateProfileController);
usersRouter.post("/profile/avatar", jwtRequired, registeredUserRequired, updateAvatarController);
usersRouter.delete("/profile/avatar", jwtRequired, registeredUserRequired, resetAvatarController);
usersRouter.post("/profile/change-password", jwtRequired, registeredUserRequired, changePasswordController);
usersRouter.delete("/profile", jwtRequired, registeredUserRequired, deleteAccountController);

// MFA — setup/verify/disable/status/regenerate require an authenticated
// session; verify-login/send-email-code are pre-auth (gated by the signed
// mfaPendingToken issued from login, not a raw user id).
usersRouter.post("/mfa/setup", jwtRequired, registeredUserRequired, setupMfaController);
usersRouter.post("/mfa/verify", jwtRequired, registeredUserRequired, verifyMfaSetupController);
usersRouter.post("/mfa/disable", jwtRequired, registeredUserRequired, disableMfaController);
usersRouter.post("/mfa/backup-codes/regenerate", jwtRequired, registeredUserRequired, regenerateBackupCodesController);
usersRouter.get("/mfa/status", jwtRequired, registeredUserRequired, getMfaStatusController);
usersRouter.post("/mfa/send-email-code", emailActionLimiter, sendMfaLoginEmailCodeController);
usersRouter.post("/mfa/verify-login", verifyMfaLoginController);
