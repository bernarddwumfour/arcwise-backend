-- CreateEnum
CREATE TYPE "AiProvider" AS ENUM ('anthropic', 'openai', 'google');

-- CreateTable
CREATE TABLE "AiModel" (
    "id" TEXT NOT NULL,
    "provider" "AiProvider" NOT NULL,
    "modelId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiModel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AiModel_provider_key" ON "AiModel"("provider");

-- Seed the 3 provider rows. Anthropic starts active (already the live
-- default). openai/google modelId values are best-effort placeholders —
-- verify against current provider model catalogs; update via a follow-up
-- migration if wrong, not a hand edit (no UI path to change modelId).
INSERT INTO "AiModel" ("id", "provider", "modelId", "label", "isActive", "createdAt", "updatedAt")
VALUES
  ('74bb9591-710f-4125-ada4-55aeb24d4ab8', 'anthropic', 'claude-opus-4-8', 'Claude Opus 4.8', true,  CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('67d67126-e469-4feb-9b6a-2e31d7116084', 'openai',    'gpt-5.5',         'GPT-5.5',         false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('bc36488a-c827-4f38-8578-780c68ed235c', 'google',    'gemini-3-pro',    'Gemini 3 Pro',    false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
