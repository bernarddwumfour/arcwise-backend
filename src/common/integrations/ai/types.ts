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
