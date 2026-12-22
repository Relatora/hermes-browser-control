import { type FromBridge, REJECTED, REPLACED, type ToBridge } from '../shared/bridge-protocol.ts';
import {
  BRIDGE_KEY,
  type BridgeSettings,
  type BridgeStatus,
  readBridgeSettings,
} from '../shared/bridge-settings.ts';
import { newChallenge, prove, verify } from '../shared/handshake.ts';
import type { ToolResult } from '../shared/tools.ts';

/** Messages on an open socket keep Chrome from stopping the service worker. */
const PING_MS = 20_000;
const RETRY_MS = 3000;
const ACTIVE_MS = 60_000;
const ALARM = 'bridge';
const PAUSED_KEY = 'hermesPaused';

/**
 * The extension's end of the bridge. The extension makes the connection, since it cannot listen.
 *
 * It keeps trying while it is switched on, because Hermes may start at any time. An alarm starts
 * the service worker again after Chrome has stopped it.
 */
export class BridgeClient {
  onStatus?: (status: BridgeStatus) => void;
  /** Hermes gave up on a call, was stopped, or went away. */
  onInterrupted?: () => void;
  status: BridgeStatus = { connection: 'off', active: false, paused: false };

  private readonly run: (name: string, args: Record<string, unknown>) => Promise<ToolResult>;
  private socket?: WebSocket;
  private retry?: ReturnType<typeof setTimeout>;
  private idle?: ReturnType<typeof setTimeout>;

  constructor(run: BridgeClient['run']) {
    this.run = run;
    chrome.alarms.onAlarm.addListener(({ name }) => {
      if (name === ALARM) this.connect();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[BRIDGE_KEY]) this.restart();
    });
    this.start();
  }

  /** Refuses everything Hermes asks for from now on, including what it is waiting for. */
  pause(): void {
    chrome.storage.session.set({ [PAUSED_KEY]: true });
    this.update({ paused: true, active: false });
    this.onInterrupted?.();
  }

  resume(): void {
    chrome.storage.session.remove(PAUSED_KEY);
    this.update({ paused: false });
  }

  private async start(): Promise<void> {
    // Chrome may have restarted the service worker. That must not undo the user's Stop.
    const stored = await chrome.storage.session.get(PAUSED_KEY);
    if (stored[PAUSED_KEY]) this.update({ paused: true });
    await this.connect();
  }

  private restart(): void {
    const old = this.socket;
    this.socket = undefined;
    old?.close();
    clearTimeout(this.retry);
    this.connect();
  }

  private async connect(): Promise<void> {
    const settings = await readBridgeSettings();
    if (!settings.enabled || !settings.code) {
      await chrome.alarms.clear(ALARM);
      return this.update({ connection: 'off' });
    }
    await chrome.alarms.create(ALARM, { periodInMinutes: 0.5 });
    if (this.socket) return;
    this.open(settings);
  }

  private open({ port, code }: BridgeSettings): void {
    if (this.status.connection === 'off') this.update({ connection: 'searching' });
    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    this.socket = socket;
    const client = newChallenge();
    let server = '';
    let trusted = false;
    let ping: ReturnType<typeof setInterval> | undefined;
    const send = (message: ToBridge) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    };

    socket.onmessage = async ({ data }) => {
      const message = JSON.parse(data) as FromBridge;
      if (message.type === 'hello') {
        server = message.challenge;
        const proof = await prove(code, 'extension', { server, client });
        send({ type: 'auth', role: 'extension', challenge: client, proof });
      } else if (message.type === 'welcome') {
        // Any program could be on this port. It gets no say until it knows the code as well.
        trusted = await verify(code, 'server', { server, client }, message.proof);
        if (!trusted) return socket.close();
        ping = setInterval(() => send({ type: 'ping' }), PING_MS);
        this.update({ connection: 'connected' });
      } else if (message.type === 'call' && trusted) {
        send({ type: 'result', id: message.id, result: await this.answer(message) });
      } else if (message.type === 'cancel' && trusted) this.onInterrupted?.();
    };
    socket.onclose = ({ code: reason }) => {
      clearInterval(ping);
      if (this.socket !== socket) return; // Replaced on purpose by restart().
      this.socket = undefined;
      if (trusted) this.onInterrupted?.();
      if (reason === REJECTED || reason === REPLACED) {
        // Trying again would fail the same way, or fight with the other Chrome over the bridge.
        chrome.alarms.clear(ALARM);
        this.update({
          connection: reason === REJECTED ? 'wrong-code' : 'replaced',
          active: false,
        });
        return;
      }
      this.update({ connection: 'searching', active: false });
      this.retry = setTimeout(() => this.connect(), RETRY_MS);
    };
  }

  private async answer({ name, args }: Extract<FromBridge, { type: 'call' }>): Promise<ToolResult> {
    if (this.status.paused) {
      return {
        text: 'The user has stopped you from using the browser. Do not try again until they say so.',
        isError: true,
      };
    }
    clearTimeout(this.idle);
    this.update({ active: true });
    const result = await this.run(name, args);
    this.idle = setTimeout(() => this.update({ active: false }), ACTIVE_MS);
    return result;
  }

  private update(change: Partial<BridgeStatus>): void {
    this.status = { ...this.status, ...change };
    this.onStatus?.(this.status);
  }
}
