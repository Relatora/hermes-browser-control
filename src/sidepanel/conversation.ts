import { runAgent, type StopReason } from '../agent/loop.ts';
import { HERMES_PROMPT, systemPrompt } from '../agent/prompt.ts';
import { createProvider, ProviderError } from '../providers/index.ts';
import { allowModelServer } from '../providers/origin-rule.ts';
import type { ChatMessage, ToolCall } from '../shared/chat.ts';
import { providerConfig, readSettings } from '../shared/settings.ts';
import { type ToolResult, toolsFor } from '../shared/tools.ts';
import type { Connection } from './connection.ts';

export type Entry =
  | { kind: 'user'; text: string }
  | { kind: 'agent'; text: string }
  | { kind: 'step'; call: ToolCall; result?: ToolResult }
  /** Something Hermes did with a tool of its own. */
  | { kind: 'remote'; label: string }
  | {
      kind: 'notice';
      tone: 'info' | 'problem';
      text: string;
      hint?: string;
      canContinue?: boolean;
    };

export interface ConversationState {
  entries: Entry[];
  /** The answer being written right now. */
  draft: string;
  running: boolean;
}

const NOTICES: Record<Exclude<StopReason, 'done'>, Omit<Entry & { kind: 'notice' }, 'kind'>> = {
  stopped: { tone: 'info', text: 'Stopped.' },
  limit: {
    tone: 'info',
    text: 'Paused after reaching the step limit.',
    hint: 'You can raise the limit in Settings.',
    canContinue: true,
  },
  stuck: {
    tone: 'problem',
    text: 'Stopped because the same step kept giving the same result.',
    hint: 'Try describing the task in smaller steps, or use a more capable model.',
    canContinue: true,
  },
  silent: {
    tone: 'problem',
    text: 'The model gave no answer.',
    hint: 'It may not support tools, or its context may be full. Start a new chat or try another model.',
  },
};

/** One chat: what the model has been told, and what the user sees of it. */
export class Conversation {
  onChange?: (state: ConversationState) => void;
  state: ConversationState = { entries: [], draft: '', running: false };

  private readonly connection: Connection;
  /** Fixed when the panel is opened for a particular tab. Otherwise the tab in view is used. */
  private readonly fixedTab?: number;
  private messages: ChatMessage[] = [];
  private controller?: AbortController;

  constructor(connection: Connection, fixedTab?: number) {
    this.connection = connection;
    this.fixedTab = fixedTab;
    connection.onCancelled = () => this.stop();
  }

  clear(): void {
    this.stop();
    this.messages = [];
    this.update({ entries: [], draft: '' });
  }

  stop(): void {
    this.controller?.abort();
    // Also declines an open question, which the run would otherwise wait for.
    if (this.state.running) this.connection.finish();
  }

  async send(text: string): Promise<void> {
    if (this.state.running) return;
    this.messages.push({ role: 'user', content: text });
    this.add({ kind: 'user', text });
    await this.run();
  }

  async continue(): Promise<void> {
    if (this.state.running) return;
    this.messages.push({ role: 'user', content: 'Continue.' });
    await this.run();
  }

  private async run(): Promise<void> {
    const controller = new AbortController();
    this.controller = controller;
    this.update({ running: true, draft: '' });
    try {
      const tabId = this.fixedTab ?? (await activeTab());
      if (tabId !== undefined) this.connection.useTab(tabId);

      const settings = await readSettings();
      const config = providerConfig(settings);
      await allowModelServer(config.baseUrl);
      const provider = createProvider(config);
      const system: ChatMessage = {
        role: 'system',
        content: provider.runsOurTools ? systemPrompt() : HERMES_PROMPT,
      };
      this.messages = [system, ...this.messages.filter((message) => message.role !== 'system')];

      const reason = await runAgent({
        provider,
        tools: provider.runsOurTools
          ? toolsFor({ vision: settings.providers[settings.provider].vision })
          : [],
        messages: this.messages,
        maxSteps: settings.maxSteps,
        signal: controller.signal,
        execute: (call) => this.connection.runTool(call),
        onText: (draft) => this.update({ draft }),
        onRemoteTool: (label) => this.add({ kind: 'remote', label }),
        onStep: (call) => {
          this.commitDraft();
          this.add({ kind: 'step', call });
        },
        onStepDone: (call, result) => this.finishStep(call, result),
      });
      this.commitDraft();
      if (reason !== 'done') this.add({ kind: 'notice', ...NOTICES[reason] });
    } catch (error) {
      this.commitDraft();
      this.add({
        kind: 'notice',
        tone: 'problem',
        text: error instanceof Error ? error.message : String(error),
        hint: error instanceof ProviderError ? error.hint : undefined,
        canContinue: true,
      });
    } finally {
      this.connection.finish();
      this.update({ running: false });
    }
  }

  private finishStep(call: ToolCall, result: ToolResult): void {
    this.update({
      entries: this.state.entries.map((entry) =>
        entry.kind === 'step' && entry.call.id === call.id ? { ...entry, result } : entry,
      ),
    });
  }

  private commitDraft(): void {
    if (this.state.draft) this.add({ kind: 'agent', text: this.state.draft });
  }

  private add(entry: Entry): void {
    this.update({ entries: [...this.state.entries, entry], draft: '' });
  }

  private update(change: Partial<ConversationState>): void {
    this.state = { ...this.state, ...change };
    this.onChange?.(this.state);
  }
}

async function activeTab(): Promise<number | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id;
}
