/** A model server that plays back a script, so that a test decides what "the model" does. */
import { createServer, type Server } from 'node:http';

export interface SentMessage {
  role: string;
  content: string | { type: string; image_url?: { url: string } }[];
}
type Turn = { say: string } | { tool: string; args?: Record<string, unknown>; on?: string };

export const say = (text: string): Turn => ({ say: text });
export const use = (tool: string, args: Record<string, unknown> = {}): Turn => ({ tool, args });
/** Uses a tool on the element with this name, found in the page content like a model would. */
export const on = (name: string, tool = 'click', args: Record<string, unknown> = {}): Turn => ({
  tool,
  args,
  on: name,
});

export class ScriptedModel {
  baseUrl = '';
  /** Every message of the latest request. */
  messages: SentMessage[] = [];
  private turns: Turn[] = [];
  private server?: Server;
  /** Set to hold back answers, as a slow model would. */
  delay = 0;

  play(...turns: Turn[]): void {
    this.turns = turns;
    this.messages = [];
    this.delay = 0;
  }

  /** Everything the model was told, as one text. */
  get heard(): string {
    return this.messages.map(({ content }) => JSON.stringify(content)).join('\n');
  }

  async start(): Promise<void> {
    this.server = createServer(async (request, response) => {
      // Behaves like Ollama, so the tests fail if the origin rule stops working.
      if (request.headers.origin?.startsWith('chrome-extension:')) {
        response.writeHead(403).end();
        return;
      }
      if (request.url?.endsWith('/models')) {
        response.end(JSON.stringify({ data: [{ id: 'scripted' }] }));
        return;
      }
      let body = '';
      for await (const chunk of request) body += chunk;
      this.messages = JSON.parse(body).messages;
      await new Promise((resolve) => setTimeout(resolve, this.delay));
      const delta = this.deltaFor(this.turns.shift() ?? say('(script ended)'));
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
    await new Promise<void>((resolve) => this.server?.listen(0, '127.0.0.1', resolve));
    const { port } = this.server.address() as { port: number };
    this.baseUrl = `http://127.0.0.1:${port}/v1`;
  }

  stop(): void {
    this.server?.close();
  }

  private deltaFor(turn: Turn): object {
    if ('say' in turn) return { content: turn.say };
    const args = { ...turn.args, ...(turn.on !== undefined && { ref: this.refOf(turn.on) }) };
    const call = { name: turn.tool, arguments: JSON.stringify(args) };
    return { tool_calls: [{ index: 0, id: crypto.randomUUID(), function: call }] };
  }

  private refOf(name: string): number {
    const texts = this.messages.map(({ content }) => (typeof content === 'string' ? content : ''));
    for (const text of texts.reverse()) {
      const line = text
        .split('\n')
        .find((part) => part.startsWith('[') && part.includes(`"${name}"`));
      if (line) return Number(line.slice(1, line.indexOf(']')));
    }
    throw new Error(`The model has not seen an element called "${name}"`);
  }
}
