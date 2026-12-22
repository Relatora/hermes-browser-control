import type { ChatMessage, ToolCall, ToolDefinition } from '../shared/chat.ts';
import { ProviderError, readEvents, request, type ServerDescription } from './http.ts';
import { parseArguments, toolCallsInText, visibleText } from './model-text.ts';
import type { ChatProvider, ChatRequest, ChatTurn, ModelInfo, ProviderConfig } from './types.ts';

/**
 * Any server that speaks the OpenAI chat completions API: OpenAI, OpenRouter, vLLM, llama.cpp and
 * so on. LM Studio and Hermes extend it.
 */
export class OpenAiProvider implements ChatProvider {
  readonly config: ProviderConfig;
  readonly runsOurTools: boolean = true;
  protected readonly server: ServerDescription;

  constructor(config: ProviderConfig, server?: Partial<ServerDescription>) {
    this.config = config;
    this.server = {
      name: 'The model server',
      baseUrl: config.baseUrl,
      startHint: 'Check the address in Settings and your connection.',
      ...server,
    };
  }

  /** The address that `/chat/completions` is appended to. Used exactly as the user entered it. */
  protected get apiRoot(): string {
    return this.config.baseUrl.replace(/\/+$/, '');
  }

  protected headers(): Record<string, string> {
    const { apiKey } = this.config;
    return {
      'Content-Type': 'application/json',
      ...(apiKey && { Authorization: `Bearer ${apiKey}` }),
    };
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    const response = await request(this.server, `${this.apiRoot}/models`, {
      headers: this.headers(),
      signal,
    });
    const { data } = (await response.json()) as { data?: { id: string }[] };
    return (data ?? []).map(({ id }) => ({ id }));
  }

  async chat({ messages, tools, signal, onText, onRemoteTool }: ChatRequest): Promise<ChatTurn> {
    const response = await request(this.server, `${this.apiRoot}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      signal,
      body: JSON.stringify({
        model: this.config.model,
        stream: true,
        messages: messages.flatMap(toOpenAiMessages),
        ...(this.runsOurTools && tools.length > 0 && { tools: tools.map(toOpenAiTool) }),
      }),
    });

    let raw = '';
    let truncated = false;
    const calls: PartialCall[] = [];
    for await (const { name, data } of readEvents(response)) {
      if (data === '[DONE]') break;
      const chunk = parseChunk(data);
      if (!chunk) continue;
      if (name === 'hermes.tool.progress') {
        if (chunk.status !== 'completed') onRemoteTool?.(chunk.label ?? chunk.tool ?? 'Working');
        continue;
      }
      if (chunk.error) {
        const detail = typeof chunk.error === 'string' ? chunk.error : chunk.error.message;
        throw new ProviderError(
          `${this.server.name} stopped: ${detail}`,
          'Try again, or pick another model.',
        );
      }
      const choice = chunk.choices?.[0];
      if (choice?.finish_reason === 'length') truncated = true;
      if (choice?.delta?.content) {
        raw += choice.delta.content;
        onText?.(visibleText(raw));
      }
      for (const fragment of choice?.delta?.tool_calls ?? []) collect(calls, fragment);
    }

    const structured = calls.map(finishCall);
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

interface CallFragment {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string | Record<string, unknown> };
}

interface StreamChunk {
  error?: string | { message?: string };
  choices?: {
    delta?: { content?: string | null; tool_calls?: CallFragment[] };
    finish_reason?: string | null;
  }[];
  // Hermes progress events use a shape of their own.
  tool?: string;
  label?: string;
  status?: string;
}

interface PartialCall {
  index: number;
  id: string;
  name: string;
  args: string;
}

function parseChunk(data: string): StreamChunk | undefined {
  try {
    return JSON.parse(data);
  } catch {
    return undefined; // Keep-alive comments and similar noise.
  }
}

/** A call arrives in pieces: first its name, then its arguments a few characters at a time. */
function collect(calls: PartialCall[], fragment: CallFragment): void {
  const last = calls.at(-1);
  // Servers that leave out the index send each call whole, so a new name means a new call.
  const index = fragment.index ?? (last && !fragment.function?.name ? last.index : calls.length);
  let call = calls.find((candidate) => candidate.index === index);
  if (!call) {
    call = { index, id: '', name: '', args: '' };
    calls.push(call);
  }
  if (fragment.id) call.id = fragment.id;
  if (fragment.function?.name) call.name = fragment.function.name;
  const args = fragment.function?.arguments;
  if (args) call.args += typeof args === 'string' ? args : JSON.stringify(args);
}

function finishCall({ id, name, args }: PartialCall): ToolCall {
  return { id: id || crypto.randomUUID(), name, ...parseArguments(args) };
}

function toOpenAiTool({ name, description, parameters }: ToolDefinition) {
  return { type: 'function', function: { name, description, parameters } };
}

/** One message can become two: the API has no images in tool results, so they follow as a user turn. */
function toOpenAiMessages(message: ChatMessage): object[] {
  switch (message.role) {
    case 'assistant':
      return [
        {
          role: 'assistant',
          content: message.content,
          ...(message.toolCalls.length > 0 && {
            tool_calls: message.toolCalls.map(({ id, name, args }) => ({
              id,
              type: 'function',
              function: { name, arguments: JSON.stringify(args) },
            })),
          }),
        },
      ];
    case 'tool': {
      const result = { role: 'tool', tool_call_id: message.toolCallId, content: message.content };
      if (!message.image) return [result];
      const url = `data:${message.image.mimeType};base64,${message.image.data}`;
      return [result, { role: 'user', content: [{ type: 'image_url', image_url: { url } }] }];
    }
    default:
      return [message];
  }
}
