/**
 * The program Hermes starts.
 *
 *   node hermes-browser-bridge.mjs         serve MCP on standard input and output
 *   node hermes-browser-bridge.mjs code    show the pairing code for the extension
 */

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DEFAULT_BRIDGE_PORT } from '../shared/bridge-protocol.ts';
import { Bridge } from './bridge.ts';
import { createMcpServer } from './mcp-server.ts';
import { pairingCode } from './pairing-code.ts';

/** Filled in by the build. */
declare const BRIDGE_VERSION: string;

const code = await pairingCode();

if (process.argv[2] === 'code') {
  console.log(`Pairing code: ${code}\n\nPaste it in Chrome: side panel, Settings, Hermes.`);
} else {
  const bridge = new Bridge({
    code,
    port: Number(process.env.HERMES_BROWSER_PORT) || DEFAULT_BRIDGE_PORT,
    log: (message) => console.error(`[browser bridge] ${message}`),
  });
  const quit = () => bridge.stop().finally(() => process.exit(0));
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
  // Hermes ends a server by closing its input. Without this the port would stay taken.
  process.stdin.on('close', quit);

  // MCP answers right away. The port can take a moment, and calls wait for it.
  bridge.start().catch((error) => {
    console.error(`[browser bridge] ${error.message}`);
    process.exit(1);
  });
  await createMcpServer(bridge, BRIDGE_VERSION).connect(new StdioServerTransport());
}
