import { describe, expect, it } from 'vitest';
import { toolCallsInText, visibleText } from '../../src/providers/model-text.ts';

const TOOLS = new Set(['click', 'navigate']);
const calls = (raw: string) =>
  toolCallsInText(raw, TOOLS).map(({ name, args }) => ({ name, args }));

describe('visibleText', () => {
  it.each([
    ['plain', 'Hello.', 'Hello.'],
    ['finished reasoning', '<think>hmm</think>\nHello.', 'Hello.'],
    ['reasoning still arriving', '<think>hmm, the us', ''],
    ['reasoning opened by the template', 'hmm</think>Hello.', 'Hello.'],
    ['a tag cut in half', 'Hello. <tool_c', 'Hello.'],
    ['a tool call', 'Clicking. <tool_call>{"name":"click"}</tool_call>', 'Clicking.'],
    ['a comparison, which is not a tag', 'Is 3 < 5?', 'Is 3 < 5?'],
  ])('handles %s', (_case, raw, shown) => {
    expect(visibleText(raw)).toBe(shown);
  });
});

describe('toolCallsInText', () => {
  it('reads the Hermes format', () => {
    expect(calls('<tool_call>\n{"name":"click","arguments":{"ref":4}}\n</tool_call>')).toEqual([
      { name: 'click', args: { ref: 4 } },
    ]);
  });

  it('reads the Qwen format', () => {
    const raw =
      '<tool_call><function=navigate><parameter=url>\nhttps://a.test\n</parameter></function></tool_call>';
    expect(calls(raw)).toEqual([{ name: 'navigate', args: { url: 'https://a.test' } }]);
  });

  it('reads an answer that is nothing but JSON', () => {
    expect(calls('```json\n{"name":"click","arguments":"{\\"ref\\":1}"}\n```')).toEqual([
      { name: 'click', args: { ref: 1 } },
    ]);
  });

  it('ignores calls the model only thought about, and tools that do not exist', () => {
    expect(calls('<think><tool_call>{"name":"click"}</tool_call></think>Done.')).toEqual([]);
    expect(calls('{"name":"format_disk","arguments":{}}')).toEqual([]);
  });
});
