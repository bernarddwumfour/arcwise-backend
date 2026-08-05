import { Resend } from "resend";
import { env } from "../../config/env.ts";
import { logger } from "../logger.ts";
import { ProviderError } from "../AppError.ts";

// One client class per external service, per BACKEND-RULES.md §10. Without
// RESEND_API_KEY configured, sends are logged instead — lets the full
// signup/verify/reset flow work in local dev with no email provider set up.
class EmailClient {
  private resend = env.RESEND_API_KEY ? new Resend(env.RESEND_API_KEY) : null;

  private async send({ to, subject, html }: { to: string; subject: string; html: string }) {
    if (!this.resend) {
      logger.info({ to, subject, html }, "EMAIL (no RESEND_API_KEY set — logging instead of sending)");
      return;
    }
    try {
      await this.resend.emails.send({ from: env.EMAIL_FROM, to, subject, html });
    } catch (err) {
      logger.error({ err, to, subject }, "Resend send failed");
      throw new ProviderError("Failed to send email");
    }
  }

  sendVerificationEmail(to: string, token: string) {
    const url = `${env.FRONTEND_BASE_URL}/verify-email?token=${encodeURIComponent(token)}`;
    return this.send({
      to,
      subject: "Verify your email — myUpskill",
      html: `<p>Confirm your email to finish setting up your account.</p><p><a href="${url}">${url}</a></p><p>This link expires in 24 hours.</p>`,
    });
  }

  sendPasswordResetEmail(to: string, token: string) {
    const url = `${env.FRONTEND_BASE_URL}/reset-password?token=${encodeURIComponent(token)}&email=${encodeURIComponent(to)}`;
    return this.send({
      to,
      subject: "Reset your password — myUpskill",
      html: `<p>Reset your password by clicking the link below.</p><p><a href="${url}">${url}</a></p><p>This link expires in 1 hour. If you didn't request this, you can ignore this email.</p>`,
    });
  }

  sendPasswordChangedEmail(to: string) {
    return this.send({
      to,
      subject: "Your password was changed — myUpskill",
      html: `<p>Your password was just changed. If this wasn't you, reset your password immediately.</p>`,
    });
  }

  sendMfaSetupCode(to: string, code: string) {
    return this.send({
      to,
      subject: "Your two-factor setup code — myUpskill",
      html: `<p>Enter this code to finish turning on email-based two-factor authentication:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px;">${code}</p><p>This code expires in 5 minutes.</p>`,
    });
  }

  sendMfaLoginCode(to: string, code: string) {
    return this.send({
      to,
      subject: "Your sign-in code — myUpskill",
      html: `<p>Enter this code to finish signing in:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px;">${code}</p><p>This code expires in 5 minutes. If this wasn't you, change your password immediately.</p>`,
    });
  }
}

export const emailClient = new EmailClient();
