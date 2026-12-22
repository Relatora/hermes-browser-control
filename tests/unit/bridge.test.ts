import { createServer } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { Bridge } from '../../src/bridge/bridge.ts';
import { EXTENSION_ORIGIN } from '../../src/shared/extension-id.ts';
import { newChallenge, prove, verify } from '../../src/shared/handshake.ts';

const CODE = 'a-pairing-code-for-tests';
const cleanUp: (() => unknown)[] = [];
afterEach(async () => {
  for (const task of cleanUp.splice(0).reverse()) await task();
});

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

async function startBridge(port: number, code = CODE): Promise<Bridge> {
  const bridge = new Bridge({ port, code });
  cleanUp.push(() => bridge.stop());
  await bridge.start();
  return bridge;
}

/** Stands in for the extension: answers every call with its name, unless told to stay silent. */
function fakeExtension(
  port: number,
  { code = CODE, origin = EXTENSION_ORIGIN, silent = false } = {},
) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`, { origin });
  cleanUp.push(() => socket.terminate());
  const client = newChallenge();
  const received: string[] = [];
  const outcome = new Promise<string>((resolve) => {
    let server = '';
    socket.on('message', async (data) => {
      const message = JSON.parse(String(data));
      received.push(message.type);
      if (message.type === 'hello') {
        server = message.challenge;
        const proof = await prove(code, 'extension', { server, client });
        socket.send(JSON.stringify({ type: 'auth', role: 'extension', challenge: client, proof }));
      } else if (message.type === 'welcome') {
        const honest = await verify(code, 'server', { server, client }, message.proof);
        resolve(honest ? 'connected' : 'impostor');
      } else if (message.type === 'call' && !silent) {
        const result = { text: `did ${message.name}` };
        socket.send(JSON.stringify({ type: 'result', id: message.id, result }));
      }
    });
    socket.on('close', (reason) => resolve(`closed ${reason}`));
    socket.on('error', () => resolve('refused'));
  });
  return { socket, outcome, received };
}

describe('Bridge', () => {
  it('carries a call to the extension and back', async () => {
    const port = await freePort();
    const bridge = await startBridge(port);
    expect(await fakeExtension(port).outcome).toBe('connected');
    expect(await bridge.call('read_page', {})).toEqual({ text: 'did read_page' });
  });

  it('waits for an extension that is about to connect', async () => {
    const port = await freePort();
    const bridge = await startBridge(port);
    const call = bridge.call('read_page', {});
    fakeExtension(port);
    expect((await call).text).toBe('did read_page');
  });

  it('turns away a wrong code, web pages, and programs posing as the extension', async () => {
    const port = await freePort();
    await startBridge(port);
    expect(await fakeExtension(port, { code: 'some-other-code' }).outcome).toBe('closed 4401');
    expect(await fakeExtension(port, { origin: 'https://evil.test' }).outcome).toBe('refused');
    expect(await fakeExtension(port, { origin: '' }).outcome).toBe('closed 4401');
  });

  it('lets a second bridge call through the first, and take over when it exits', async () => {
    const port = await freePort();
    const first = await startBridge(port);
    const second = await startBridge(port);
    expect([first.role, second.role]).toEqual(['hub', 'peer']);
    await fakeExtension(port).outcome;
    expect((await second.call('click', {})).text).toBe('did click');

    await first.stop();
    await expect.poll(() => second.role).toBe('hub');
    await fakeExtension(port).outcome;
    expect((await second.call('scroll', {})).text).toBe('did scroll');
  });

  it('refuses to join a bridge with another code', async () => {
    const port = await freePort();
    await startBridge(port);
    await expect(startBridge(port, 'some-other-code')).rejects.toThrow('another pairing code');
  });

  it('passes a cancellation on, from a peer as well', async () => {
    const port = await freePort();
    await startBridge(port);
    const peer = await startBridge(port);
    const extension = fakeExtension(port, { silent: true });
    await extension.outcome;
    const controller = new AbortController();
    const call = peer.call('click', {}, controller.signal);
    await expect.poll(() => extension.received).toContain('call');
    controller.abort();
    expect((await call).isError).toBe(true);
    await expect.poll(() => extension.received).toContain('cancel');
  });

  it('fails open calls when Chrome goes away', async () => {
    const port = await freePort();
    const bridge = await startBridge(port);
    const extension = fakeExtension(port, { silent: true });
    await extension.outcome;
    const call = bridge.call('click', {});
    await expect.poll(() => extension.received).toContain('call');
    extension.socket.terminate();
    expect((await call).text).toContain('disconnected');
  });
});

describe('handshake', () => {
  it('ties a proof to its side, its challenges and its code', async () => {
    const challenges = { server: newChallenge(), client: newChallenge() };
    const proof = await prove(CODE, 'extension', challenges);
    expect(await verify(CODE, 'extension', challenges, proof)).toBe(true);
    expect(await verify(CODE, 'server', challenges, proof)).toBe(false);
    expect(await verify('other', 'extension', challenges, proof)).toBe(false);
    const later = { ...challenges, server: newChallenge() };
    expect(await verify(CODE, 'extension', later, proof)).toBe(false);
    expect(await verify(CODE, 'extension', challenges, undefined)).toBe(false);
  });
});
