import type { ElementInfo } from '../page/elements.ts';

/** Something the agent wants to do, before anyone has judged it. */
export interface ActionRequest {
  tool: string;
  origin: string;
  /** The element it acts on, when there is one. */
  element?: ElementInfo;
  /** What a person would need to know: the text to type, the address to open. */
  detail?: string;
  /** The action activates the element, as a click or the Enter key does. */
  activates: boolean;
  /** The Enter key in a text field, which sends in chats and submits in forms. */
  entersText?: boolean;
  /** The page's own question, when this answers a `confirm()` dialog. */
  dialogMessage?: string;
}

/**
 * Stands between every tool call and the page. Both methods resolve when the action may go ahead
 * and throw `DeniedError` when it may not.
 */
export interface Gate {
  allowSite(origin: string): Promise<void>;
  allowAction(request: ActionRequest): Promise<void>;
}

/** The user said no. `message` tells the model how to carry on, `summary` is for the user. */
export class DeniedError extends Error {
  readonly summary: string;

  constructor(message: string, summary: string) {
    super(message);
    this.summary = summary;
  }
}
