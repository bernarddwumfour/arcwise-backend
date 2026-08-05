import { prisma } from "../../prisma.ts";
import { env } from "../../../config/env.ts";
import { ProviderError } from "../../AppError.ts";
import { AnthropicAiClient } from "./AnthropicAiClient.ts";
import { OpenAiClient } from "./OpenAiClient.ts";
import { GoogleAiClient } from "./GoogleAiClient.ts";
import { DeepSeekAiClient } from "./DeepSeekAiClient.ts";
import type { AiClient } from "./types.ts";
import type { AiProvider } from "../../../../generated/prisma/enums.ts";

// Single source of truth for provider -> env API key. Reused by the registry
// itself, the aiModels serializer's `hasApiKey` flag, and the activate-model
// service guard. Keys never leave env vars — never stored in the DB, never
// serialized in any API response.
export function apiKeyForProvider(provider: AiProvider): string | undefined {
  switch (provider) {
    case "anthropic":
      return env.ANTHROPIC_API_KEY;
    case "openai":
      return env.OPENAI_API_KEY;
    case "google":
      return env.GOOGLE_AI_API_KEY;
    case "deepseek":
      return env.DEEPSEEK_API_KEY;
  }
}

// Resolves fresh on every call — no caching, so a staff admin flipping the
// active model takes effect on the very next AI call, no restart needed.
export async function getActiveAiClient(): Promise<AiClient> {
  const active = await prisma.aiModel.findFirst({ where: { isActive: true } });
  if (!active) throw new ProviderError("No active AI model is configured");

  const apiKey = apiKeyForProvider(active.provider);
  if (!apiKey)
    throw new ProviderError(`No API key configured for ${active.provider}`);

  switch (active.provider) {
    case "anthropic":
      return new AnthropicAiClient(active.modelId, apiKey);
    case "openai":
      return new OpenAiClient(active.modelId, apiKey);
    case "google":
      return new GoogleAiClient(active.modelId, apiKey);
    case "deepseek":
      return new DeepSeekAiClient(active.modelId, apiKey);
  }
}
