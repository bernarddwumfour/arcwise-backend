UPDATE "AiModel"
SET
  "modelId" = 'gemini-3.5-flash',
  "label" = 'Gemini 3.5 Flash',
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "provider" = 'google';
