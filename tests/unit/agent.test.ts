import { describe, expect, it, vi } from 'vitest';
import { characterBudget, fitHistory } from '../../src/agent/history.ts';
import { type AgentRun, runAgent } from '../../src/agent/loop.ts';
import type { ChatRequest, ChatTurn } from '../../src/providers/types.ts';
import type { ChatMessage, ToolCall } from '../../src/shared/chat.ts';
import { toolsFor } from '../../src/shared/tools.ts';

const call = (name: string, args: Record<string, unknown> = {}): ToolCall => ({
  id: crypto.randomUUID(),
  name,
  args,
});
const act = (...toolCalls: ToolCall[]): ChatTurn => ({ text: '', toolCalls, truncated: false });
const say = (text: string): ChatTurn => ({ text, toolCalls: [], truncated: false });

/** A model that plays back `turns`, and repeats the last one when it runs out. */
function setUp(turns: ChatTurn[], overrides: Partial<AgentRun> = {}) {
  const requests: ChatRequest[] = [];
  const controller = new AbortController();
  const run: AgentRun = {
    provider: {
      config: {
        kind: 'openai',
        baseUrl: '',
        apiKey: '',
        model: 'm',
        contextLength: 16384,
        think: false,
      },
      runsOurTools: true,
      listModels: async () => [],
      chat: async (request) => {
        requests.push(request);
        return structuredClone(turns[Math.min(requests.length, turns.length) - 1] as ChatTurn);
      },
    },
    tools: toolsFor({ vision: false }),
    messages: [{ role: 'user', content: 'go' }],
    execute: vi.fn(async () => ({ text: 'ok' })),
    maxSteps: 10,
    signal: controller.signal,
    ...overrides,
  };
  return { run, requests, controller };
}

describe('runAgent', () => {
  it('acts, sees the result, then answers', async () => {
    const { run, requests } = setUp([act(call('click', { ref: 1 })), say('Done.')]);
    expect(await runAgent(run)).toBe('done');
    expect(run.messages.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'tool',
      'assistant',
    ]);
    expect(requests).toHaveLength(2);
  });

  it('gives mistakes back to the model instead of failing', async () => {
    const broken = { ...call('click'), argsError: 'Arguments must be a JSON object.' };
    const { run } = setUp([act(call('teleport')), act(broken), say('Sorry.')]);
    expect(await runAgent(run)).toBe('done');
    expect(run.execute).not.toHaveBeenCalled();
    const results = run.messages.filter((message) => message.role === 'tool');
    expect(results[0]?.content).toContain('no tool "teleport"');
    expect(results[1]?.content).toContain('JSON object');
  });

  it('skips the rest of a batch once one call fails, but answers every call', async () => {
    const execute = vi.fn(async () => ({ text: 'covered', isError: true }));
    const { run } = setUp([act(call('click', { ref: 1 }), call('click', { ref: 2 })), say('Hm.')], {
      execute,
    });
    await runAgent(run);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(run.messages.filter((message) => message.role === 'tool')).toHaveLength(2);
  });

  it('warns about a repeated call, then gives up', async () => {
    const { run } = setUp([act(call('click', { ref: 1 }))]);
    expect(await runAgent(run)).toBe('stuck');
    expect(run.execute).toHaveBeenCalledTimes(4);
    expect(run.messages.filter((m) => m.content.includes('same call before'))).toHaveLength(3);
  });

  it('allows the same call while the page keeps changing', async () => {
    let page = 0;
    const execute = async () => ({ text: `page ${++page}` });
    const { run } = setUp([act(call('click', { ref: 1 }))], { execute });
    expect(await runAgent(run)).toBe('limit');
    expect(page).toBe(10);
  });

  it('stops in the middle of a batch and leaves a valid history', async () => {
    const { run, controller } = setUp([act(call('click', { ref: 1 }), call('click', { ref: 2 }))]);
    run.execute = vi.fn(async () => {
      controller.abort();
      return { text: 'ok' };
    });
    expect(await runAgent(run)).toBe('stopped');
    expect(run.execute).toHaveBeenCalledTimes(1);
    expect(run.messages.at(-1)?.content).toBe('Stopped by the user.');
  });

  it('reminds a silent model once', async () => {
    const { run } = setUp([say(''), say('Here.')]);
    expect(await runAgent(run)).toBe('done');
    expect(await runAgent(setUp([say('')]).run)).toBe('silent');
  });
});

describe('fitHistory', () => {
  const page = (label: string, size = 100): ChatMessage[] => [
    { role: 'assistant', content: '', toolCalls: [{ id: label, name: 'read_page', args: {} }] },
    {
      role: 'tool',
      toolCallId: label,
      toolName: 'read_page',
      content: `Clicked ${label}.\n\n<page_content>\n${label.repeat(size)}\n</page_content>`,
      image: { mimeType: 'image/jpeg', data: label },
    },
  ];
  const system: ChatMessage = { role: 'system', content: 'rules' };
  const user = (content: string): ChatMessage => ({ role: 'user', content });

  it('keeps the two latest pages and one image, and what was done before', () => {
    const fitted = fitHistory(
      [system, user('go'), ...page('a'), ...page('b'), ...page('c')],
      100_000,
    );
    const tools = fitted.filter((message) => message.role === 'tool');
    expect(tools[0]?.content).toBe('Clicked a.\n\n(older page content removed)');
    expect(tools[1]?.content).toContain('bbb');
    expect(tools.map((message) => !!message.image)).toEqual([false, false, true]);
  });

  it('never separates a call from its result, and keeps the rules and the request', () => {
    const history = [system, user('first'), ...page('a'), user('second')];
    for (let step = 0; step < 30; step++)
      history.push(...page(String.fromCharCode(97 + step), 300));
    const fitted = fitHistory(history, 2000);
    expect(fitted[0]).toEqual(system);
    expect(fitted[1]).toEqual(user('second'));
    const calls = fitted.flatMap((m) =>
      m.role === 'assistant' ? m.toolCalls.map((c) => c.id) : [],
    );
    const results = fitted.flatMap((m) => (m.role === 'tool' ? [m.toolCallId] : []));
    expect(calls).toEqual(results);
    expect(calls.length).toBeGreaterThan(0);
  });

  it('cuts a page that is bigger than everything', () => {
    const fitted = fitHistory([system, user('go'), ...page('a', 50_000)], 8000);
    const size = fitted.reduce((sum, message) => sum + message.content.length, 0);
    expect(size).toBeLessThan(8000);
    expect(fitted.at(-1)?.content).toMatch(/<\/page_content>$/);
  });

  it('leaves the stored conversation alone', () => {
    const history = [system, user('go'), ...page('a'), ...page('b'), ...page('c')];
    const before = structuredClone(history);
    fitHistory(history, 500);
    expect(history).toEqual(before);
  });

  it('leaves room for the answer', () => {
    expect(characterBudget(16384)).toBeLessThan(16384 * 3.3);
    expect(characterBudget(1000)).toBe(4000);
  });
});
