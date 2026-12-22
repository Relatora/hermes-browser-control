import type { ChatMessage, ToolCall, ToolDefinition } from '../shared/chat.ts';

export type ProviderKind = 'ollama' | 'lmstudio' | 'openai' | 'hermes';

export interface ProviderConfig {
  kind: ProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Tokens the model may use for prompt and answer together. Ollama is told this value. */
  contextLength: number;
  /** Ollama only: let a reasoning model think before each step. Slower, sometimes more accurate. */
  think: boolean;
}

export interface ModelInfo {
  id: string;
  /** `undefined` means the server does not say. */
  tools?: boolean;
  vision?: boolean;
  thinking?: boolean;
  contextLength?: number;
}

export interface ChatRequest {
  messages: ChatMessage[];
  tools: ToolDefinition[];
  signal: AbortSignal;
  /** Called with everything visible so far, not with the latest fragment. */
  onText?: (text: string) => void;
  /** Hermes only: progress of tools that Hermes runs on its side. */
  onRemoteTool?: (label: string) => void;
}

export interface ChatTurn {
  text: string;
  toolCalls: ToolCall[];
  /** The answer was cut off by the output or context limit. */
  truncated: boolean;
}

export interface ChatProvider {
  readonly config: ProviderConfig;
  /** False for Hermes, which runs its own tools and ignores the ones it is sent. */
  readonly runsOurTools: boolean;
  listModels(signal?: AbortSignal): Promise<ModelInfo[]>;
  chat(request: ChatRequest): Promise<ChatTurn>;
}
