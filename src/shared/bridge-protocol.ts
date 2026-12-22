import type { BridgeRole } from './handshake.ts';
import type { ToolResult } from './tools.ts';

export const DEFAULT_BRIDGE_PORT = 8767;

/** Messages between the extension and the bridge, as JSON over a WebSocket. */
export type FromBridge =
  | { type: 'hello'; challenge: string }
  | { type: 'welcome'; proof: string }
  | { type: 'call'; id: string; name: string; args: Record<string, unknown> }
  /** Whoever made the call no longer waits for it. */
  | { type: 'cancel'; id: string }
  | { type: 'result'; id: string; result: ToolResult };

export type ToBridge =
  | { type: 'auth'; role: BridgeRole; challenge: string; proof: string }
  | { type: 'result'; id: string; result: ToolResult }
  /** Peers call too: they pass on what their own Hermes asked for. */
  | { type: 'call'; id: string; name: string; args: Record<string, unknown> }
  | { type: 'cancel'; id: string }
  | { type: 'ping' };

/** Close codes. Reconnecting does not help with a wrong pairing code. */
export const REJECTED = 4401;
export const REPLACED = 4409;
