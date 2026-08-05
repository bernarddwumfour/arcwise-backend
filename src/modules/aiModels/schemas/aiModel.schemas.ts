import type { AiModel } from "../../../../generated/prisma/client.ts";
import { apiKeyForProvider } from "../../../common/integrations/ai/registry.ts";

// The key itself is never serialized anywhere — only a boolean presence
// flag, so the admin UI knows which providers are actually usable without
// ever seeing or handling the key value.
export function serializeAiModel(model: AiModel) {
  return {
    id: model.id,
    provider: model.provider,
    modelId: model.modelId,
    label: model.label,
    isActive: model.isActive,
    hasApiKey: Boolean(apiKeyForProvider(model.provider)),
  };
}
