ALTER TYPE "AiProvider" ADD VALUE 'deepseek';

INSERT INTO "AiModel" ("id", "provider", "modelId", "label", "isActive", "createdAt", "updatedAt")
VALUES (
  '9b6dcafd-69b0-4ccf-b82d-dff04f3e7672',
  'deepseek',
  'deepseek-v4-flash',
  'DeepSeek V4 Flash',
  false,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);
