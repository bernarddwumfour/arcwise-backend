import OpenAI from "openai";
import { ProviderError } from "../../AppError.ts";
import { logger } from "../../logger.ts";
import {
  AI_CLIENT_TIMEOUT_MS,
  type AiClient,
  type GenerateStructuredArgs,
  type StreamTextArgs,
} from "./types.ts";

export class OpenAiClient implements AiClient {
  private client: OpenAI;

  constructor(
    private modelId: string,
    apiKey: string,
  ) {
    this.client = new OpenAI({ apiKey, timeout: AI_CLIENT_TIMEOUT_MS });
  }

  async generateStructured<T>({
    system,
    prompt,
    schema,
    maxOutputTokens = 4096,
  }: GenerateStructuredArgs<T>): Promise<T> {
    try {
      const completion = await this.client.chat.completions.create({
        model: this.modelId,
        max_completion_tokens: maxOutputTokens,
        messages: [
          { role: "developer", content: system },
          { role: "user", content: prompt },
        ],
      });
      const raw = JSON.parse(completion.choices[0]?.message?.content ?? "{}");
      return schema(raw);
    } catch (err) {
      logger.error({ err, provider: "openai" }, "OpenAI call failed");
      // See DeepSeekAiClient for why schema-validator ProviderErrors must
      // not be rewrapped into a generic message.
      if (err instanceof ProviderError) throw err;
      throw new ProviderError("AI generation failed");
    }
  }

  async *streamText({
    system,
    prompt,
    maxOutputTokens = 4096,
  }: StreamTextArgs): AsyncIterable<string> {
    try {
      const stream = await this.client.chat.completions.create({
        model: this.modelId,
        max_completion_tokens: maxOutputTokens,
        stream: true,
        messages: [
          { role: "developer", content: system },
          { role: "user", content: prompt },
        ],
      });
      for await (const part of stream) {
        const text = part.choices[0]?.delta?.content;
        if (text) yield text;
      }
    } catch (err) {
      logger.error({ err, provider: "openai" }, "OpenAI stream failed");
      throw new ProviderError("AI generation failed");
    }
  }
}
