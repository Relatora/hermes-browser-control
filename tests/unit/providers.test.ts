import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProvider, type ProviderConfig, ProviderError } from '../../src/providers/index.ts';
import type { ToolDefinition } from '../../src/shared/chat.ts';

const CLICK: ToolDefinition = {
  name: 'click',
  description: 'Click',
  parameters: { type: 'object', properties: { ref: { type: 'integer' } } },
};

function config(overrides: Partial<ProviderConfig>): ProviderConfig {
  return {
    kind: 'openai',
    baseUrl: 'http://server.test/v1',
    apiKey: '',
    model: 'm',
    contextLength: 16384,
    think: false,
    ...overrides,
  };
}

/** Answers the next request with `body`, delivered `size` characters at a time. */
function serve(body: string, { size = 7, status = 200 } = {}) {
  const chunks = body.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? [];
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });
  const mock = vi.fn(async (_url: string, _init: RequestInit) => new Response(stream, { status }));
  vi.stubGlobal('fetch', mock);
  return {
    url: () => mock.mock.calls[0]?.[0],
    body: () => JSON.parse(String(mock.mock.calls[0]?.[1].body)),
  };
}

const sse = (...chunks: object[]) =>
  `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('')}data: [DONE]\n\n`;
const delta = (value: object, finish_reason: string | null = null) => ({
  choices: [{ delta: value, finish_reason }],
});
const signal = new AbortController().signal;
const ask = (overrides: Partial<ProviderConfig>, extra = {}) =>
  createProvider(config(overrides)).chat({
    messages: [{ role: 'user', content: 'hi' }],
    tools: [CLICK],
    signal,
    ...extra,
  });

afterEach(() => vi.unstubAllGlobals());

describe('OpenAI-compatible servers', () => {
  it('joins text and tool calls that arrive in fragments', async () => {
    serve(
      sse(
        delta({ content: 'On ' }),
        delta({ content: 'it.' }),
        delta({ tool_calls: [{ index: 0, id: 'a', function: { name: 'click', arguments: '' } }] }),
        delta({ tool_calls: [{ index: 0, function: { arguments: '{"re' } }] }),
        delta({ tool_calls: [{ index: 0, function: { arguments: 'f":3}' } }] }),
        delta({
          tool_calls: [{ index: 1, id: 'b', function: { name: 'click', arguments: '{}' } }],
        }),
        delta({}, 'tool_calls'),
      ),
    );
    const seen: string[] = [];
    const turn = await ask({}, { onText: (text: string) => seen.push(text) });
    expect(seen).toEqual(['On', 'On it.']);
    expect(turn.toolCalls).toEqual([
      { id: 'a', name: 'click', args: { ref: 3 } },
      { id: 'b', name: 'click', args: {} },
    ]);
  });

  it('keeps calls apart when the server sends no index', async () => {
    serve(
      sse(
        delta({ tool_calls: [{ id: 'a', function: { name: 'click', arguments: '{"ref":1}' } }] }),
        delta({ tool_calls: [{ id: 'b', function: { name: 'click', arguments: '{"ref":2}' } }] }),
      ),
    );
    expect((await ask({})).toolCalls.map((call) => call.args)).toEqual([{ ref: 1 }, { ref: 2 }]);
  });

  it('reports broken arguments instead of throwing', async () => {
    serve(
      sse(delta({ tool_calls: [{ index: 0, function: { name: 'click', arguments: '{ref' } }] })),
    );
    expect((await ask({})).toolCalls[0]?.argsError).toContain('{ref');
  });

  it('sends a screenshot as a user message after the tool result', async () => {
    const sent = serve(sse(delta({ content: 'ok' })));
    await createProvider(config({})).chat({
      messages: [
        { role: 'assistant', content: '', toolCalls: [{ id: 'a', name: 'screenshot', args: {} }] },
        {
          role: 'tool',
          toolCallId: 'a',
          toolName: 'screenshot',
          content: 'Taken.',
          image: { mimeType: 'image/jpeg', data: 'QUJD' },
        },
      ],
      tools: [],
      signal,
    });
    const { messages } = sent.body();
    expect(messages.map((message: { role: string }) => message.role)).toEqual([
      'assistant',
      'tool',
      'user',
    ]);
    expect(messages[2].content[0].image_url.url).toBe('data:image/jpeg;base64,QUJD');
  });

  it('turns an error in the middle of a stream into a ProviderError', async () => {
    serve(sse({ error: { message: 'model crashed' } }));
    await expect(ask({})).rejects.toThrow('model crashed');
  });
});

describe('Ollama', () => {
  const chunk = (value: object) => `${JSON.stringify(value)}\n`;

  it('sets the context length and returns tool calls with IDs', async () => {
    const sent = serve(
      chunk({
        message: {
          content: '',
          tool_calls: [{ function: { name: 'click', arguments: { ref: 2 } } }],
        },
      }) + chunk({ done: true, done_reason: 'stop' }),
    );
    const turn = await ask({ kind: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1' });
    expect(sent.url()).toBe('http://127.0.0.1:11434/api/chat');
    expect(sent.body().options.num_ctx).toBe(16384);
    expect(turn.toolCalls[0]).toMatchObject({ name: 'click', args: { ref: 2 } });
    expect(turn.toolCalls[0]?.id).toBeTruthy();
  });

  it('lists chat models only, with what they can do', async () => {
    serve(
      JSON.stringify({
        models: [
          { name: 'embed', capabilities: ['embedding'] },
          {
            name: 'qwen3:8b',
            capabilities: ['completion', 'tools'],
            details: { context_length: 40960 },
          },
        ],
      }),
    );
    const models = await createProvider(config({ kind: 'ollama' })).listModels();
    expect(models).toEqual([
      { id: 'qwen3:8b', tools: true, vision: false, thinking: false, contextLength: 40960 },
    ]);
  });
});

describe('LM Studio', () => {
  it('reads tool and image support, and the context the model was loaded with', async () => {
    const sent = serve(
      JSON.stringify({
        data: [
          {
            id: 'gemma',
            type: 'vlm',
            capabilities: ['tool_use'],
            max_context_length: 131072,
            loaded_context_length: 8192,
          },
          { id: 'nomic', type: 'embeddings' },
        ],
      }),
    );
    const provider = createProvider(config({ kind: 'lmstudio', baseUrl: 'http://127.0.0.1:1234' }));
    expect(await provider.listModels()).toEqual([
      { id: 'gemma', tools: true, vision: true, contextLength: 8192 },
    ]);
    expect(sent.url()).toBe('http://127.0.0.1:1234/api/v0/models');
  });
});

describe('Hermes', () => {
  it('sends no tools, and passes on progress of the ones Hermes runs', async () => {
    const sent = serve(
      'event: hermes.tool.progress\ndata: {"tool":"click","label":"Clicking","status":"running"}\n\n' +
        'event: hermes.tool.progress\ndata: {"tool":"click","status":"completed"}\n\n' +
        sse(delta({ content: 'Done' })),
    );
    const progress: string[] = [];
    const turn = await ask(
      { kind: 'hermes', baseUrl: 'http://127.0.0.1:8642', apiKey: 'k' },
      { onRemoteTool: (label: string) => progress.push(label) },
    );
    expect(sent.url()).toBe('http://127.0.0.1:8642/v1/chat/completions');
    expect(sent.body().tools).toBeUndefined();
    expect(progress).toEqual(['Clicking']);
    expect(turn.text).toBe('Done');
  });
});

describe('errors', () => {
  it('says how to start a server that is not running', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    const error = await ask({ kind: 'lmstudio' }).catch((reason) => reason);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error.hint).toContain('start the server');
  });

  it('passes a deliberate stop through untouched', async () => {
    const controller = new AbortController();
    controller.abort();
    const abort = new DOMException('Aborted', 'AbortError');
    vi.stubGlobal('fetch', () => Promise.reject(abort));
    await expect(ask({}, { signal: controller.signal })).rejects.toBe(abort);
  });

  it.each([
    [401, '{"error":{"message":"bad key"}}', 'API key'],
    [400, '{"error":"request exceeds the available context size, n_ctx"}', 'context length'],
    [404, '{"error":"model not found"}', 'installed'],
    [500, '{"error":"unable to allocate CUDA_Host buffer"}', 'free memory'],
  ])('explains a %i', async (status, body, hint) => {
    serve(body, { status });
    const error = await ask({}).catch((reason) => reason);
    expect(error.hint).toContain(hint);
  });
});
