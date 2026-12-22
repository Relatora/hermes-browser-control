import { DEFAULT_BRIDGE_PORT } from './bridge-protocol.ts';

export interface BridgeSettings {
  enabled: boolean;
  code: string;
  port: number;
}

/** Kept apart from the other settings, because the service worker watches it for changes. */
export const BRIDGE_KEY = 'bridge';

export async function readBridgeSettings(): Promise<BridgeSettings> {
  const stored = await chrome.storage.local.get(BRIDGE_KEY);
  const settings = stored[BRIDGE_KEY] as Partial<BridgeSettings> | undefined;
  return { enabled: false, code: '', port: DEFAULT_BRIDGE_PORT, ...settings };
}

export async function writeBridgeSettings(settings: BridgeSettings): Promise<void> {
  await chrome.storage.local.set({ [BRIDGE_KEY]: settings });
}

export interface BridgeStatus {
  connection: 'off' | 'searching' | 'connected' | 'wrong-code' | 'replaced';
  /** Hermes used the browser within the last minute. */
  active: boolean;
  /** The user stopped Hermes. Its calls are refused until they let it go on. */
  paused: boolean;
}
