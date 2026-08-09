// Every provider client applies this at construction — none of the SDKs
// default to anything shorter than 10 minutes, which combined with no
// background job queue (everything runs inline in the request/response
// cycle) means a hung provider could hold a request open indefinitely.
// Comfortably above real observed generation times (measured up to ~180s
// for the slowest provider/prompt combination this session) without being
// unbounded.
export const AI_CLIENT_TIMEOUT_MS = 180_000;

export interface GenerateStructuredArgs<T> {
  system: string;
  prompt: string;
  schema: (raw: unknown) => T;
  maxOutputTokens?: number;
}

export interface StreamTextArgs {
  system: string;
  prompt: string;
  maxOutputTokens?: number;
}

export interface AiClient {
  generateStructured<T>(args: GenerateStructuredArgs<T>): Promise<T>;
  streamText(args: StreamTextArgs): AsyncIterable<string>;
}
