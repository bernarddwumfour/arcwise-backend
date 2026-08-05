import { GoogleGenAI } from "@google/genai";
import { ProviderError } from "../../AppError.ts";
import { logger } from "../../logger.ts";
import type {
  AiClient,
  GenerateStructuredArgs,
  StreamTextArgs,
} from "./types.ts";

export class GoogleAiClient implements AiClient {
  private client: GoogleGenAI;

  constructor(
    private modelId: string,
    apiKey: string,
  ) {
    this.client = new GoogleGenAI({ apiKey });
  }

  async generateStructured<T>({
    system,
    prompt,
    schema,
    maxOutputTokens = 4096,
  }: GenerateStructuredArgs<T>): Promise<T> {
    try {
      const response = await this.client.models.generateContent({
        model: this.modelId,
        contents: prompt,
        config: {
          systemInstruction: system,
          responseMimeType: "application/json",
          maxOutputTokens,
        },
      });
      const raw = JSON.parse(response.text ?? "{}");
      return schema(raw);
    } catch (err) {
      logger.error({ err, provider: "google" }, "Google call failed");
      throw new ProviderError("AI generation failed");
    }
  }

  async *streamText({
    system,
    prompt,
    maxOutputTokens = 4096,
  }: StreamTextArgs): AsyncIterable<string> {
    try {
      const stream = await this.client.models.generateContentStream({
        model: this.modelId,
        contents: prompt,
        config: { systemInstruction: system, maxOutputTokens },
      });
      for await (const response of stream) {
        if (response.text) yield response.text;
      }
    } catch (err) {
      logger.error({ err, provider: "google" }, "Google stream failed");
      throw new ProviderError("AI generation failed");
    }
  }
}
