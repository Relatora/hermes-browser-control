import { type FromUi, type ToUi, UI_PORT } from '../shared/messages.ts';
import type { Question } from '../shared/permissions.ts';

/** The open side panels and approval windows. */
export class UiPorts {
  onMessage?: (message: FromUi, reply: (message: ToUi) => void) => void;
  onConnect?: (send: (message: ToUi) => void) => void;
  /** The last page that could show anything has closed. */
  onAllClosed?: () => void;
  private readonly ports = new Set<chrome.runtime.Port>();
  private windowId?: number;

  constructor() {
    chrome.runtime.onConnect.addListener((port) => {
      // Content scripts can open ports too, and run beside untrusted code. Only our own pages count.
      const isOurPage = port.sender?.url?.startsWith(chrome.runtime.getURL(''));
      if (port.name !== UI_PORT || !isOurPage) return port.disconnect();
      this.ports.add(port);
      const send = (message: ToUi) => {
        if (this.ports.has(port)) port.postMessage(message);
      };
      port.onMessage.addListener((message: FromUi) => this.onMessage?.(message, send));
      port.onDisconnect.addListener(() => {
        this.ports.delete(port);
        if (this.ports.size === 0) this.onAllClosed?.();
      });
      this.onConnect?.(send);
    });
    chrome.windows.onRemoved.addListener((id) => {
      if (id === this.windowId) this.windowId = undefined;
    });
  }

  broadcast(message: ToUi): void {
    for (const port of this.ports) port.postMessage(message);
  }

  /** Shows the questions wherever a page is open, or in a small window of their own. */
  async showQuestions(questions: Question[]): Promise<void> {
    this.broadcast({ type: 'questions', questions });
    if (questions.length === 0 || this.ports.size > 0) return;
    if (this.windowId !== undefined) {
      await chrome.windows.update(this.windowId, { focused: true });
      return;
    }
    const opened = await chrome.windows.create({
      url: 'approval.html',
      type: 'popup',
      width: 440,
      height: 420,
    });
    this.windowId = opened?.id;
  }
}
