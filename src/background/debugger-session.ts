import { ToolError } from './args.ts';

const PROTOCOL = '1.3';
/** Long enough to cover a model thinking, so the page doesn't jump as Chrome's bar comes and goes. */
const IDLE_MS = 60_000;

export interface PageDialog {
  type: 'alert' | 'confirm' | 'prompt' | 'beforeunload';
  message: string;
}

/**
 * One tab attached through the DevTools protocol, which is how input becomes trusted.
 *
 * It attaches on first use and lets go after a quiet minute.
 */
export class DebuggerSession {
  /** Decides about a dialog that opened while an action was running. Resolves to accept or not. */
  onDialog?: (dialog: PageDialog) => Promise<boolean>;
  /** The user pressed Cancel on Chrome's "started debugging this browser" bar. */
  onCancelled?: () => void;

  readonly tabId: number;
  private attached = false;
  private idleTimer?: ReturnType<typeof setTimeout>;

  constructor(tabId: number) {
    this.tabId = tabId;
    chrome.debugger.onEvent.addListener(this.handleEvent);
    chrome.debugger.onDetach.addListener(this.handleDetach);
  }

  async send<T = object>(method: string, params: object = {}): Promise<T> {
    await this.attach();
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.detach(), IDLE_MS);
    return (await chrome.debugger.sendCommand(
      { tabId: this.tabId },
      method,
      params as Record<string, unknown>,
    )) as T;
  }

  async detach(): Promise<void> {
    clearTimeout(this.idleTimer);
    if (!this.attached) return;
    this.attached = false;
    await chrome.debugger.detach({ tabId: this.tabId }).catch(() => {});
  }

  /** Ends the session for good, for example when its tab closes. */
  async dispose(): Promise<void> {
    await this.detach();
    chrome.debugger.onEvent.removeListener(this.handleEvent);
    chrome.debugger.onDetach.removeListener(this.handleDetach);
  }

  private async attach(): Promise<void> {
    if (this.attached) return;
    try {
      await chrome.debugger.attach({ tabId: this.tabId }, PROTOCOL);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      // Our own attachment can outlive a service worker restart. Then there is nothing to do.
      if (!/already attached/i.test(reason)) {
        throw new ToolError(`Chrome does not allow controlling this page (${reason}).`);
      }
    }
    this.attached = true;
    const target = { tabId: this.tabId };
    // Page events report dialogs, which otherwise freeze the page with no explanation.
    await chrome.debugger.sendCommand(target, 'Page.enable');
    // Lets the page behave as focused while you look at another window or tab.
    await chrome.debugger.sendCommand(target, 'Emulation.setFocusEmulationEnabled', {
      enabled: true,
    });
  }

  private readonly handleEvent = async (
    source: chrome.debugger.Debuggee,
    method: string,
    params?: object,
  ) => {
    if (source.tabId !== this.tabId || method !== 'Page.javascriptDialogOpening') return;
    // With no action running the dialog is the user's own, so it stays for them to answer.
    if (!this.onDialog) return;
    const accept = await this.onDialog(params as PageDialog).catch(() => false);
    await chrome.debugger
      .sendCommand({ tabId: this.tabId }, 'Page.handleJavaScriptDialog', { accept })
      .catch(() => {}); // The user may have answered it first.
  };

  private readonly handleDetach = (source: chrome.debugger.Debuggee, reason: string) => {
    if (source.tabId !== this.tabId) return;
    this.attached = false;
    clearTimeout(this.idleTimer);
    if (reason === 'canceled_by_user') this.onCancelled?.();
  };
}
