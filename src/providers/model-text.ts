import type { ToolCall } from '../shared/chat.ts';

/**
 * Cleaning up what models write into their answer.
 *
 * Servers are meant to separate reasoning and tool calls from the text. With local models that
 * depends on the chat template, and often it does not happen. Then the answer contains
 * `<think>` sections and, in the format Hermes models introduced, `<tool_call>` blocks.
 */

const HIDDEN_BLOCKS = /<(think|thinking|tool_call)>[\s\S]*?(<\/\1>|$)/g;
const PARTIAL_TAG = /<\/?[a-z_]*$/;

/** The text to show a person. Works on a half-received answer, hiding tags as they arrive. */
export function visibleText(raw: string): string {
  let text = raw.replace(HIDDEN_BLOCKS, '');
  // Some templates open the reasoning section themselves, so only its end is in the answer.
  const orphanEnd = text.lastIndexOf('</think>');
  if (orphanEnd >= 0) text = text.slice(orphanEnd + '</think>'.length);
  return text.replace(PARTIAL_TAG, '').trim();
}

/** Finds tool calls written as text. Only names in `knownTools` count. */
export function toolCallsInText(raw: string, knownTools: ReadonlySet<string>): ToolCall[] {
  const answer = raw.replace(/<(think|thinking)>[\s\S]*?(<\/\1>|$)/g, '');
  const blocks = [...answer.matchAll(/<tool_call>([\s\S]*?)(?:<\/tool_call>|$)/g)].map(
    (match) => match[1] ?? '',
  );
  // A whole answer that is one JSON object is a call as well, fenced or not.
  if (blocks.length === 0) {
    const bare = answer.trim().match(/^(?:```(?:json)?\s*)?(\{[\s\S]*\})(?:\s*```)?$/);
    if (bare?.[1]) blocks.push(bare[1]);
  }
  return blocks.flatMap((block) => {
    const call = parseJsonCall(block) ?? parseXmlCall(block);
    return call && knownTools.has(call.name) ? [{ id: crypto.randomUUID(), ...call }] : [];
  });
}

/** `{"name": "click", "arguments": {"ref": 3}}` */
function parseJsonCall(block: string): Omit<ToolCall, 'id'> | undefined {
  try {
    const { name, arguments: args, parameters } = JSON.parse(block);
    return typeof name === 'string' ? { name, ...parseArguments(args ?? parameters) } : undefined;
  } catch {
    return undefined;
  }
}

/** `<function=click><parameter=ref>3</parameter></function>`, used by recent Qwen models. */
function parseXmlCall(block: string): Omit<ToolCall, 'id'> | undefined {
  const name = block.match(/<function=([\w-]+)>/)?.[1];
  if (!name) return undefined;
  const args: Record<string, unknown> = {};
  for (const [, key, value] of block.matchAll(
    /<parameter=([\w-]+)>\n?([\s\S]*?)\n?<\/parameter>/g,
  )) {
    if (key) args[key] = value;
  }
  return { name, args };
}

/** Accepts arguments as an object or as JSON text, since servers differ. */
export function parseArguments(value: unknown): Pick<ToolCall, 'args' | 'argsError'> {
  if (value === undefined || value === null || value === '') return { args: {} };
  if (typeof value === 'object' && !Array.isArray(value)) {
    return { args: value as Record<string, unknown> };
  }
  try {
    const parsed = JSON.parse(String(value));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return { args: parsed };
  } catch {
    // Reported below, together with JSON that is valid but not an object.
  }
  return {
    args: {},
    argsError: `Arguments must be a JSON object. Received: ${String(value).slice(0, 200)}`,
  };
}
