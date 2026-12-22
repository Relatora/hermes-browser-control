import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Panel } from './browser.ts';
import { useBrowser } from './setup.ts';

/** Plays the part of Hermes: starts the built bridge and calls its tools over MCP. */
const PORT = 20_000 + Math.floor(Math.random() * 20_000);
const at = useBrowser();
let home: string;
const clients: Client[] = [];

async function startHermes(): Promise<Client> {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['dist/bridge/hermes-browser-bridge.mjs'],
      env: {
        ...(process.env as Record<string, string>),
        HERMES_BROWSER_HOME: home,
        HERMES_BROWSER_PORT: String(PORT),
      },
      stderr: 'ignore',
    }),
  );
  clients.push(client);
  return client;
}

const textOf = (result: unknown) =>
  (result as { content: { text?: string }[] }).content.map((part) => part.text ?? '').join('\n');

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'hermes-bridge-'));
  await startHermes();
  await at.app.worker.evaluate((bridge) => chrome.storage.local.set({ bridge }), {
    enabled: true,
    port: PORT,
    code: await readFile(join(home, 'pairing-code'), 'utf8'),
  });
}, 30_000);
afterAll(async () => {
  await Promise.all(clients.map((client) => client.close()));
  await rm(home, { recursive: true, force: true });
});

describe('Hermes', () => {
  it('lists the tools', async () => {
    const { tools } = await (clients[0] as Client).listTools();
    expect(tools.map((tool) => tool.name)).toContain('read_page');
    expect(tools).toHaveLength(12);
  });

  it('is let in through a window of its own when no panel is open', async () => {
    const page = await at.app.browser.newPage();
    await page.goto(at.url('hermes', '/shop'));
    await page.bringToFront();
    const reading = (clients[0] as Client).callTool({ name: 'read_page' });
    const target = await at.app.browser.waitForTarget(
      (candidate) => candidate.url().includes('approval.html'),
      { timeout: 10_000 },
    );
    const view = await target.page();
    if (!view) throw new Error('The approval window has no page');
    const window = new Panel(view);
    expect(await window.question()).toContain('Let Hermes use');
    // The window closes itself after the last answer, so there is nothing to wait for in it.
    await view.locator('.question ::-p-text(Allow for now)').click();
    expect(textOf(await reading)).toContain('PELICAN');
  });

  it('works from a second Hermes process, and stops when told to', async () => {
    const second = await startHermes();
    await at.open('hermes2', '/shop');
    const opened = second.callTool({
      name: 'open_tab',
      arguments: { url: at.url('hermes2', '/thanks') },
    });
    await at.panel.answer('Allow for now');
    expect(textOf(await opened)).toContain('# Thanks');

    // The new tab opened in the window used last, which here is the one standing in for the panel.
    await at.panel.view.bringToFront();
    await at.panel.view.locator('.strip-active ::-p-text(Stop)').click();
    await at.panel.view.waitForFunction(() =>
      document.body.innerText.includes('Hermes is stopped'),
    );
    const refused = await second.callTool({ name: 'read_page' });
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toContain('stopped you');
    await at.panel.view.locator('.strip ::-p-text(Let it go on)').click();
    expect(textOf(await second.callTool({ name: 'read_page' }))).toContain('# Thanks');
  });
});
