import OpenAI from "openai";
import { ProviderError } from "../../AppError.ts";
import { logger } from "../../logger.ts";
import { AI_CLIENT_TIMEOUT_MS, type AiClient, type GenerateStructuredArgs, type StreamTextArgs } from "./types.ts";

const DEEPSEEK_BASE_URL = "https://api.deepseek.com";

export class DeepSeekAiClient implements AiClient {
  private client: OpenAI;

  constructor(private modelId: string, apiKey: string) {
    this.client = new OpenAI({ apiKey, baseURL: DEEPSEEK_BASE_URL, timeout: AI_CLIENT_TIMEOUT_MS });
  }

  async generateStructured<T>({ system, prompt, schema, maxOutputTokens = 4096 }: GenerateStructuredArgs<T>): Promise<T> {
    try {
      const completion = await this.client.chat.completions.create({
        model: this.modelId,
        max_tokens: maxOutputTokens,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
      });
      const raw = JSON.parse(completion.choices[0]?.message?.content ?? "{}");
      return schema(raw);
    } catch (err) {
      logger.error({ err, provider: "deepseek" }, "DeepSeek call failed");
      // A ProviderError here already came from the schema validator with a
      // specific, meaningful message (e.g. "AI returned unexpected lesson
      // content") — rewrapping it into a generic message would destroy that
      // information for both the client response and future debugging.
      if (err instanceof ProviderError) throw err;
      throw new ProviderError("AI generation failed");
    }
  }

  async *streamText({ system, prompt, maxOutputTokens = 4096 }: StreamTextArgs): AsyncIterable<string> {
    try {
      const stream = await this.client.chat.completions.create({
        model: this.modelId,
        max_tokens: maxOutputTokens,
        stream: true,
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
      });
      for await (const part of stream) {
        const content = part.choices[0]?.delta?.content;
        if (content) yield content;
      }
    } catch (err) {
      logger.error({ err, provider: "deepseek" }, "DeepSeek stream failed");
      throw new ProviderError("AI generation failed");
    }
  }
}
