import type { BridgeStatus } from '../shared/bridge-settings.ts';
import type { ToolCall } from '../shared/chat.ts';
import { type FromUi, type ToUi, UI_PORT } from '../shared/messages.ts';
import type { Answer, Question } from '../shared/permissions.ts';
import type { ToolResult } from '../shared/tools.ts';

/** Chrome stops a service worker after 30 idle seconds. */
const PING_MS = 20_000;

/** The page's line to the service worker. Reconnects by itself if the worker restarts. */
export class Connection {
  onQuestions?: (questions: Question[]) => void;
  onCancelled?: () => void;
  onBridge?: (status: BridgeStatus) => void;
  private port?: chrome.runtime.Port;
  private readonly waiting = new Map<string, (result: ToolResult) => void>();

  constructor() {
    setInterval(() => this.send({ type: 'ping' }), PING_MS);
  }

  connect(): chrome.runtime.Port {
    if (this.port) return this.port;
    const port = chrome.runtime.connect({ name: UI_PORT });
    port.onMessage.addListener((message: ToUi) => this.receive(message));
    port.onDisconnect.addListener(() => {
      this.port = undefined;
      this.onQuestions?.([]);
      for (const settle of this.waiting.values()) {
        settle({
          text: 'The extension restarted in the middle of this. Try again.',
          isError: true,
        });
      }
      this.waiting.clear();
    });
    this.port = port;
    return port;
  }

  runTool({ name, args }: ToolCall): Promise<ToolResult> {
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.send({ type: 'run-tool', id, name, args });
    });
  }

  useTab(tabId: number): void {
    this.send({ type: 'use-tab', tabId });
  }

  answer(questionId: string, answer: Answer): void {
    this.send({ type: 'answer', questionId, answer });
  }

  pauseHermes(): void {
    this.send({ type: 'pause-hermes' });
  }

  resumeHermes(): void {
    this.send({ type: 'resume-hermes' });
  }

  finish(): void {
    this.send({ type: 'finish' });
  }

  private send(message: FromUi): void {
    this.connect().postMessage(message);
  }

  private receive(message: ToUi): void {
    switch (message.type) {
      case 'tool-result':
        this.waiting.get(message.id)?.(message.result);
        this.waiting.delete(message.id);
        break;
      case 'questions':
        this.onQuestions?.(message.questions);
        break;
      case 'bridge':
        this.onBridge?.(message.status);
        break;
      case 'cancelled':
        if (message.client === 'panel') this.onCancelled?.();
    }
  }
}
