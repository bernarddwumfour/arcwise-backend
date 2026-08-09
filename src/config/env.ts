import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  PORT: z.coerce.number().default(4000),
  CORS_ORIGIN: z.string().min(1),

  DATABASE_URL: z.string().min(1),

  JWT_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),

  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-opus-4-8"),

  // These *_MODEL defaults are informational only (documents a fallback
  // model id per provider) — at runtime the active AiModel DB row's modelId
  // is what's actually used, see common/integrations/ai/registry.ts.
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-5.5"),

  // GOOGLE_AI_* (not GOOGLE_*) to avoid confusion with GOOGLE_CLIENT_ID/SECRET
  // below, which are for Google OAuth login, not the Gemini API.
  GOOGLE_AI_API_KEY: z.string().optional(),
  GOOGLE_AI_MODEL: z.string().default("gemini-3.5-flash"),

  DEEPSEEK_API_KEY: z.string().optional(),
  DEEPSEEK_MODEL: z.string().default("deepseek-v4-flash"),

  REDIS_URL: z.string().optional(),

  // Absent RESEND_API_KEY → EmailClient logs the email instead of sending it
  // (dev-friendly fallback, see common/integrations/EmailClient.ts).
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("Arcwise <onboarding@resend.dev>"),
  FRONTEND_BASE_URL: z.string().min(1),

  // Google OAuth — optional so the app still boots without it configured;
  // the /users/google route itself fails clearly if these are missing.
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().optional(),

  // System-admin bootstrap — see common/adminSeed.ts. Comma-separated,
  // positionally matched (1st email <-> 1st password). Re-applied on every
  // boot; see adminSeed.ts for the exact create-vs-update behavior.
  ADMIN_EMAILS: z.string().optional(),
  ADMIN_PASSWORDS: z.string().optional(),
});

export const env = envSchema.parse(process.env);
