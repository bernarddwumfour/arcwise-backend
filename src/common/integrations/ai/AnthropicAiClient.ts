import Anthropic from "@anthropic-ai/sdk";
import { ProviderError } from "../../AppError.ts";
import { logger } from "../../logger.ts";
import {
  AI_CLIENT_TIMEOUT_MS,
  type AiClient,
  type GenerateStructuredArgs,
  type StreamTextArgs,
} from "./types.ts";

export class AnthropicAiClient implements AiClient {
  private client: Anthropic;

  constructor(
    private modelId: string,
    apiKey: string,
  ) {
    this.client = new Anthropic({ apiKey, timeout: AI_CLIENT_TIMEOUT_MS });
  }

  async generateStructured<T>({
    system,
    prompt,
    schema,
    maxOutputTokens = 4096,
  }: GenerateStructuredArgs<T>): Promise<T> {
    try {
      const response = await this.client.messages.create({
        model: this.modelId,
        max_tokens: maxOutputTokens,
        system,
        messages: [{ role: "user", content: prompt }],
      });
      const block = response.content[0];
      const raw = JSON.parse(block?.type === "text" ? block.text : "{}");
      return schema(raw);
    } catch (err) {
      logger.error({ err, provider: "anthropic" }, "Anthropic call failed");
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
      const stream = this.client.messages.stream({
        model: this.modelId,
        max_tokens: maxOutputTokens,
        system,
        messages: [{ role: "user", content: prompt }],
      });
      for await (const event of stream) {
        if (
          event.type === "content_block_delta" &&
          event.delta.type === "text_delta" &&
          event.delta.text
        ) {
          yield event.delta.text;
        }
      }
    } catch (err) {
      logger.error({ err, provider: "anthropic" }, "Anthropic stream failed");
      throw new ProviderError("AI generation failed");
    }
  }
}
