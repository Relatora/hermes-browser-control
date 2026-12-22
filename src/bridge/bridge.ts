import type { IncomingMessage } from 'node:http';
import { type RawData, WebSocket, WebSocketServer } from 'ws';
import { type FromBridge, REJECTED, REPLACED, type ToBridge } from '../shared/bridge-protocol.ts';
import { EXTENSION_ORIGIN } from '../shared/extension-id.ts';
import { newChallenge, prove, verify } from '../shared/handshake.ts';
import type { ToolResult } from '../shared/tools.ts';
import { failure, PendingCalls } from './pending-calls.ts';

const NOT_CONNECTED =
  'Chrome is not connected. Ask the user to open Chrome and switch on Hermes in the settings of the Hermes Browser Control side panel.';
/** The extension may be about to reconnect, for example when Hermes has only just started. */
const CONNECT_WAIT_MS = 5000;
const AUTH_TIMEOUT_MS = 5000;
const MAX_MESSAGE_BYTES = 20 * 1024 * 1024;

export interface BridgeOptions {
  port: number;
  code: string;
  /** Diagnostics. Never standard output, which belongs to the MCP conversation. */
  log?: (message: string) => void;
}

/**
 * Carries tool calls from Hermes to the extension.
 *
 * Hermes starts one bridge per process, so the gateway and a terminal each have their own, but
 * only one can own the port the extension connects to. The first becomes the hub. The others join
 * it as peers and send their calls through it. When the hub exits, a peer takes its place.
 */
export class Bridge {
  private readonly options: BridgeOptions;
  private readonly pending = new PendingCalls();
  private hub?: WebSocketServer;
  private extension?: WebSocket;
  private upstream?: WebSocket;
  private readonly onReady = new Set<() => void>();
  private closed = false;

  constructor(options: BridgeOptions) {
    this.options = options;
  }

  get role(): 'hub' | 'peer' | 'starting' {
    if (this.hub) return 'hub';
    return this.upstream ? 'peer' : 'starting';
  }

  /** Resolves once this bridge is a hub or has joined one. */
  async start(): Promise<void> {
    while (!this.closed) {
      if (await this.becomeHub()) return;
      if (await this.joinHub()) return;
      await new Promise((resolve) => setTimeout(resolve, 100 + Math.random() * 300));
    }
  }

  async stop(): Promise<void> {
    this.closed = true;
    this.pending.failAll('The bridge is shutting down.');
    this.upstream?.close();
    for (const client of this.hub?.clients ?? []) client.terminate();
    await new Promise<void>((resolve) => (this.hub ? this.hub.close(() => resolve()) : resolve()));
  }

  async call(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<ToolResult> {
    const target = await this.target();
    if (!target) return failure(NOT_CONNECTED);
    const id = crypto.randomUUID();
    const result = this.pending.add(id);
    send(target, { type: 'call', id, name, args });
    signal?.addEventListener('abort', () => {
      send(target, { type: 'cancel', id });
      this.pending.settle(id, failure('Cancelled.'));
    });
    return result;
  }

  /** Where calls go: straight to the extension, or to the hub that has it. */
  private async target(): Promise<WebSocket | undefined> {
    const current = () => this.extension ?? this.upstream;
    if (current()) return current();
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.onReady.delete(done);
        resolve();
      };
      const timer = setTimeout(done, CONNECT_WAIT_MS);
      this.onReady.add(done);
    });
    return current();
  }

  private ready(): void {
    for (const resolve of [...this.onReady]) resolve();
  }

  // --- Hub --------------------------------------------------------------------------------------

  private becomeHub(): Promise<boolean> {
    return new Promise((resolve, reject) => {
      const server = new WebSocketServer({
        host: '127.0.0.1',
        port: this.options.port,
        maxPayload: MAX_MESSAGE_BYTES,
        // Browsers always send an origin and cannot fake it, so web pages are turned away here.
        // Programs send none. They still have to know the pairing code.
        verifyClient: ({ origin }: { origin?: string }) => !origin || origin === EXTENSION_ORIGIN,
      });
      server.once('listening', () => {
        this.hub = server;
        this.options.log?.(`Listening on 127.0.0.1:${this.options.port}`);
        resolve(true);
      });
      server.once('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'EADDRINUSE') resolve(false);
        else reject(error);
      });
      server.on('connection', (socket, request) => this.greet(socket, request));
    });
  }

  private async greet(socket: WebSocket, request: IncomingMessage): Promise<void> {
    const server = newChallenge();
    const timer = setTimeout(() => socket.close(REJECTED, 'No answer'), AUTH_TIMEOUT_MS);
    socket.once('message', async (data) => {
      clearTimeout(timer);
      const message = parse<ToBridge>(data);
      const isBrowser = request.headers.origin === EXTENSION_ORIGIN;
      if (message?.type !== 'auth' || (message.role === 'extension') !== isBrowser) {
        return socket.close(REJECTED, 'Not a valid client');
      }
      const challenges = { server, client: message.challenge };
      if (!(await verify(this.options.code, message.role, challenges, message.proof))) {
        return socket.close(REJECTED, 'Wrong pairing code');
      }
      send(socket, {
        type: 'welcome',
        proof: await prove(this.options.code, 'server', challenges),
      });
      if (message.role === 'extension') this.adoptExtension(socket);
      else this.adoptPeer(socket);
    });
    socket.on('error', () => socket.terminate());
    send(socket, { type: 'hello', challenge: server });
  }

  private adoptExtension(socket: WebSocket): void {
    // The newest wins: it is the Chrome window the user has just switched on.
    this.extension?.close(REPLACED, 'Another Chrome connected');
    this.extension = socket;
    this.options.log?.('Chrome connected');
    socket.on('message', (data) => {
      const message = parse<ToBridge>(data);
      if (message?.type === 'result') this.pending.settle(message.id, message.result);
    });
    socket.on('close', () => {
      if (this.extension !== socket) return;
      this.extension = undefined;
      this.options.log?.('Chrome disconnected');
      this.pending.failAll('Chrome disconnected before it could finish.');
    });
    this.ready();
  }

  private adoptPeer(socket: WebSocket): void {
    const running = new Map<string, AbortController>();
    socket.on('message', async (data) => {
      const message = parse<ToBridge>(data);
      if (message?.type === 'cancel') running.get(message.id)?.abort();
      if (message?.type !== 'call') return;
      const controller = new AbortController();
      running.set(message.id, controller);
      const result = await this.call(message.name, message.args, controller.signal);
      running.delete(message.id);
      send(socket, { type: 'result', id: message.id, result });
    });
    socket.on('close', () => {
      for (const controller of running.values()) controller.abort();
    });
  }

  // --- Peer -------------------------------------------------------------------------------------

  private joinHub(): Promise<boolean> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(`ws://127.0.0.1:${this.options.port}`, {
        maxPayload: MAX_MESSAGE_BYTES,
        handshakeTimeout: AUTH_TIMEOUT_MS,
      });
      const client = newChallenge();
      let server = '';
      let joined = false;
      const timer = setTimeout(() => socket.terminate(), AUTH_TIMEOUT_MS);
      socket.on('message', async (data) => {
        const message = parse<FromBridge>(data);
        if (message?.type === 'hello') {
          server = message.challenge;
          const proof = await prove(this.options.code, 'peer', { server, client });
          send(socket, { type: 'auth', role: 'peer', challenge: client, proof });
        } else if (message?.type === 'welcome') {
          clearTimeout(timer);
          const known = await verify(
            this.options.code,
            'server',
            { server, client },
            message.proof,
          );
          if (!known) return socket.terminate();
          joined = true;
          this.upstream = socket;
          this.options.log?.('Sharing the connection of another bridge');
          this.ready();
          resolve(true);
        } else if (message?.type === 'result' && joined) {
          this.pending.settle(message.id, message.result);
        }
      });
      socket.on('error', () => {}); // Always followed by "close".
      socket.on('close', (code) => {
        clearTimeout(timer);
        if (!joined) {
          if (code !== REJECTED) return resolve(false);
          const { port } = this.options;
          return reject(new Error(`Port ${port} belongs to a bridge with another pairing code.`));
        }
        this.upstream = undefined;
        this.pending.failAll('The connection to Chrome was interrupted. Try again.');
        // The hub is gone. Take over, or join whoever was faster.
        if (!this.closed) this.start().catch((error) => this.options.log?.(String(error)));
      });
    });
  }
}

function send(socket: WebSocket, message: FromBridge | ToBridge): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function parse<T>(data: RawData): T | undefined {
  try {
    return JSON.parse(data.toString()) as T;
  } catch {
    return undefined;
  }
}
