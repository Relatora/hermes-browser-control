import type { ChatMessage, ToolCall } from '../shared/chat.ts';
import { ProviderError, readLines, request, type ServerDescription } from './http.ts';
import { parseArguments, toolCallsInText, visibleText } from './model-text.ts';
import type { ChatProvider, ChatRequest, ChatTurn, ModelInfo, ProviderConfig } from './types.ts';

interface OllamaModel {
  name: string;
  capabilities?: string[];
  details?: { context_length?: number };
}

interface OllamaChunk {
  error?: string;
  message?: {
    content?: string;
    tool_calls?: { function: { name: string; arguments: unknown } }[];
  };
  done_reason?: string;
}

/**
 * Ollama through its native API.
 *
 * Its OpenAI-compatible route would be less code, but cannot set the context length. Ollama then
 * uses a small default and silently drops the start of anything longer. That start is the
 * instructions, so a long page would make the model forget what it was asked to do.
 */
export class OllamaProvider implements ChatProvider {
  readonly config: ProviderConfig;
  readonly runsOurTools = true;
  private readonly server: ServerDescription;

  constructor(config: ProviderConfig) {
    this.config = config;
    this.server = {
      name: 'Ollama',
      baseUrl: config.baseUrl,
      startHint: 'Start Ollama, then try again.',
    };
  }

  private get root(): string {
    return this.config.baseUrl.replace(/\/+$/, '').replace(/\/(v1|api)$/, '');
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    const response = await request(this.server, `${this.root}/api/tags`, { signal });
    const { models } = (await response.json()) as { models: OllamaModel[] };
    return models
      .filter(({ capabilities }) => !capabilities || capabilities.includes('completion'))
      .map(({ name, capabilities, details }) => ({
        id: name,
        tools: capabilities?.includes('tools'),
        vision: capabilities?.includes('vision'),
        thinking: capabilities?.includes('thinking'),
        contextLength: details?.context_length,
      }));
  }

  async chat({ messages, tools, signal, onText }: ChatRequest): Promise<ChatTurn> {
    const { model, contextLength, think } = this.config;
    const response = await request(this.server, `${this.root}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        model,
        stream: true,
        think,
        messages: messages.map(toOllamaMessage),
        tools: tools.map((tool) => ({ type: 'function', function: tool })),
        options: { num_ctx: contextLength },
      }),
    });

    let raw = '';
    let truncated = false;
    const structured: ToolCall[] = [];
    for await (const line of readLines(response)) {
      if (!line.trim()) continue;
      const chunk = JSON.parse(line) as OllamaChunk;
      if (chunk.error) {
        throw new ProviderError(
          `Ollama stopped: ${chunk.error}`,
          'Try again, or pick a smaller model.',
        );
      }
      if (chunk.done_reason === 'length') truncated = true;
      if (chunk.message?.content) {
        raw += chunk.message.content;
        onText?.(visibleText(raw));
      }
      for (const { function: call } of chunk.message?.tool_calls ?? []) {
        structured.push({
          id: crypto.randomUUID(),
          name: call.name,
          ...parseArguments(call.arguments),
        });
      }
    }

    return {
      text: visibleText(raw),
      toolCalls:
        structured.length > 0
          ? structured
          : toolCallsInText(raw, new Set(tools.map((tool) => tool.name))),
      truncated,
    };
  }
}

function toOllamaMessage(message: ChatMessage): object {
  switch (message.role) {
    case 'assistant':
      return {
        role: 'assistant',
        content: message.content,
        ...(message.toolCalls.length > 0 && {
          tool_calls: message.toolCalls.map(({ name, args }) => ({
            function: { name, arguments: args },
          })),
        }),
      };
    case 'tool':
      return {
        role: 'tool',
        tool_name: message.toolName,
        content: message.content,
        ...(message.image && { images: [message.image.data] }),
      };
    default:
      return message;
  }
}
