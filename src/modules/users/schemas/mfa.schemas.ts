import { z } from "zod";
import { ValidationError } from "../../../common/AppError.ts";

const mfaSetupSchema = z.object({
  method: z.enum(["app", "email"]),
});

// 6 digits for TOTP/email codes, 8 chars for a backup code — the login-time
// verify endpoint accepts either interchangeably, matching kyrios.
const mfaCodeSchema = z.object({
  code: z.string().min(6, "Code is required").max(8, "Code is required"),
});

const mfaPasswordSchema = z.object({
  password: z.string().min(1, "Password is required"),
});

const mfaVerifyLoginSchema = z.object({
  mfaPendingToken: z.string().min(1, "mfaPendingToken is required"),
  code: z.string().min(6, "Code is required").max(8, "Code is required"),
});

const mfaSendEmailCodeSchema = z.object({
  mfaPendingToken: z.string().min(1, "mfaPendingToken is required"),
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

export const validateMfaSetup = (data: unknown) => parseOrThrow(mfaSetupSchema, data);
export const validateMfaCode = (data: unknown) => parseOrThrow(mfaCodeSchema, data);
export const validateMfaPassword = (data: unknown) => parseOrThrow(mfaPasswordSchema, data);
export const validateMfaVerifyLogin = (data: unknown) => parseOrThrow(mfaVerifyLoginSchema, data);
export const validateMfaSendEmailCode = (data: unknown) => parseOrThrow(mfaSendEmailCodeSchema, data);
