/** The conversation format used inside the extension. Each provider translates it for its server. */

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** Set when the model's arguments were not valid JSON, so it can be told and try again. */
  argsError?: string;
}

/** An image as base64, without the `data:` prefix. */
export interface ChatImage {
  mimeType: string;
  data: string;
}

export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls: ToolCall[] }
  | {
      role: 'tool';
      content: string;
      toolCallId: string;
      toolName: string;
      image?: ChatImage;
    };

/** A tool as offered to the model. `parameters` is a JSON Schema object. */
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
}
