import type { BridgeStatus } from './bridge-settings.ts';
import type { Answer, Client, Question } from './permissions.ts';
import type { ToolResult } from './tools.ts';

/** What the extension's own pages and its service worker say to each other, over a named port. */
export const UI_PORT = 'ui';

export type FromUi =
  | { type: 'use-tab'; tabId: number }
  | { type: 'run-tool'; id: string; name: string; args: Record<string, unknown> }
  | { type: 'answer'; questionId: string; answer: Answer }
  /** The run ended, by itself or by the Stop button. */
  | { type: 'finish' }
  | { type: 'pause-hermes' }
  | { type: 'resume-hermes' }
  /** Keeps the service worker awake while a page is open. */
  | { type: 'ping' };

export type ToUi =
  | { type: 'tool-result'; id: string; result: ToolResult }
  | { type: 'questions'; questions: Question[] }
  | { type: 'bridge'; status: BridgeStatus }
  /** The user pressed Cancel on Chrome's own debugging bar. */
  | { type: 'cancelled'; client: Client };
