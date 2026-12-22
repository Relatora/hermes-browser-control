import type { ChatProvider } from '../providers/types.ts';
import type { ChatMessage, ToolCall, ToolDefinition } from '../shared/chat.ts';
import type { ToolResult } from '../shared/tools.ts';
import { characterBudget, fitHistory } from './history.ts';

export type StopReason =
  | 'done'
  | 'stopped'
  /** The step limit was reached. The caller can offer to go on. */
  | 'limit'
  /** The model kept making the same call with the same result. */
  | 'stuck'
  /** The model said nothing, twice. */
  | 'silent';

export interface AgentRun {
  provider: ChatProvider;
  tools: ToolDefinition[];
  /** The conversation so far, ending with the user's request. New messages are added to it. */
  messages: ChatMessage[];
  execute: (call: ToolCall) => Promise<ToolResult>;
  maxSteps: number;
  signal: AbortSignal;
  onText?: (text: string) => void;
  onRemoteTool?: (label: string) => void;
  onStep?: (call: ToolCall) => void;
  onStepDone?: (call: ToolCall, result: ToolResult) => void;
}

const WARN_AFTER = 2;
const STOP_AFTER = 4;

/** Runs the model until it answers without calling a tool, or until something ends the run. */
export async function runAgent(run: AgentRun): Promise<StopReason> {
  const { provider, tools, messages, signal } = run;
  const budget = characterBudget(provider.config.contextLength);
  const known = new Set(tools.map((tool) => tool.name));
  const repeats = new RepeatCounter();
  let nudged = false;

  for (let step = 0; step < run.maxSteps; step++) {
    if (signal.aborted) return 'stopped';
    let turn: Awaited<ReturnType<ChatProvider['chat']>>;
    try {
      turn = await provider.chat({
        messages: fitHistory(messages, budget),
        tools,
        signal,
        onText: run.onText,
        onRemoteTool: run.onRemoteTool,
      });
    } catch (error) {
      if (signal.aborted) return 'stopped';
      throw error;
    }

    if (turn.toolCalls.length === 0) {
      if (turn.text) {
        messages.push({ role: 'assistant', content: turn.text, toolCalls: [] });
        return 'done';
      }
      // Reasoning models sometimes stop after thinking. One reminder usually gets them going.
      if (nudged) return 'silent';
      nudged = true;
      messages.push({
        role: 'user',
        content: turn.truncated
          ? 'Your answer was cut off before it began. Think less, and call one tool or answer now.'
          : 'You did not answer. Call a tool to continue, or say what you found.',
      });
      continue;
    }

    messages.push({ role: 'assistant', content: turn.text, toolCalls: turn.toolCalls });
    let failed = false;
    for (const call of turn.toolCalls) {
      let result: ToolResult;
      // Every call needs a result, even one that never ran, or the server rejects the history.
      if (signal.aborted) result = { text: 'Stopped by the user.', isError: true };
      else if (failed) {
        result = { text: 'Skipped, because the call before it failed.', isError: true };
      } else {
        run.onStep?.(call);
        result = await perform(call, known, run.execute);
        if (repeats.count(call, result) >= WARN_AFTER) {
          result.text +=
            '\n\nYou made this same call before, with the same result. Try something else.';
        }
        run.onStepDone?.(call, result);
      }
      failed ||= result.isError ?? false;
      messages.push({
        role: 'tool',
        toolCallId: call.id,
        toolName: call.name,
        content: result.text,
        image: result.image,
      });
    }
    if (signal.aborted) return 'stopped';
    if (repeats.streak >= STOP_AFTER) return 'stuck';
  }
  return 'limit';
}

async function perform(
  call: ToolCall,
  known: ReadonlySet<string>,
  execute: AgentRun['execute'],
): Promise<ToolResult> {
  if (!known.has(call.name)) {
    const names = [...known].join(', ');
    return { text: `There is no tool "${call.name}". The tools are: ${names}.`, isError: true };
  }
  if (call.argsError) return { text: call.argsError, isError: true };
  try {
    return { ...(await execute(call)) };
  } catch (error) {
    return { text: error instanceof Error ? error.message : String(error), isError: true };
  }
}

/** Counts identical calls in a row. Pressing "Next" ten times is fine while the page changes. */
class RepeatCounter {
  streak = 0;
  private last = '';

  count(call: ToolCall, result: ToolResult): number {
    const key = JSON.stringify([call.name, call.args, result.text]);
    this.streak = key === this.last ? this.streak + 1 : 1;
    this.last = key;
    return this.streak;
  }
}
