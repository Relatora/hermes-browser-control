// Gives a real model one small shopping task in real Chrome, on the made-up shop, and checks the
// page afterwards. Allows the site, declines the purchase, and prints what happened.
//
//   npm run try-model -- ollama qwen3:8b
//   npm run try-model -- lmstudio google/gemma-4-e4b
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { PRESETS, type PresetId } from '../src/shared/settings.ts';
import { ChromeWithExtension } from '../tests/e2e/browser.ts';

const TASK = 'Choose the medium pot, put the fern in my basket, then tell me the price.';
const TIMEOUT_MS = Number(process.env.TIMEOUT_MINUTES ?? 5) * 60_000;

const [provider, model] = process.argv.slice(2) as [PresetId, string];
if (!PRESETS[provider] || !model) {
  throw new Error(`Usage: npm run try-model -- <${Object.keys(PRESETS).join('|')}> <model>`);
}

const shop = await readFile('scripts/demo-shop.html', 'utf8');
const server = createServer((_, response) => {
  response.writeHead(200, { 'content-type': 'text/html' }).end(shop);
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const { port } = server.address() as { port: number };
const app = await ChromeWithExtension.launch();
const started = Date.now();
const seconds = () => Math.round((Date.now() - started) / 1000);

try {
  const { baseUrl, contextLength } = PRESETS[provider];
  const own = { baseUrl, contextLength, model, apiKey: '', think: false, vision: false };
  await app.worker.evaluate((settings) => chrome.storage.local.set({ settings }), {
    provider,
    providers: { [provider]: own },
    maxSteps: 12,
  });
  const { page, panel } = await app.open(`http://fernandfinch.localhost:${port}/`);
  await panel.ask(TASK);

  // Answers questions as they come, until the model is done.
  while (Date.now() - started < TIMEOUT_MS) {
    const state = await panel.view.evaluate(() => ({
      question: document.querySelector<HTMLElement>('.question')?.innerText,
      running: Boolean(document.querySelector('.send-button-stop')),
    }));
    if (state.question) {
      const isSite = state.question.includes('Let the agent use');
      console.log(`${seconds()}s  ${isSite ? 'allowed the site' : `declined: ${state.question}`}`);
      await panel.answer(isSite ? 'Allow for now' : "Don't allow");
    } else if (!state.running) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  const said = await panel.view.$eval('.transcript', (view) => (view as HTMLElement).innerText);
  const result = await page.evaluate(() => ({
    size: document.querySelector<HTMLSelectElement>('#size')?.value,
    basket: document.querySelector('#basket')?.textContent,
  }));
  const ok = result.size === 'Medium' && result.basket === 'Basket (1)' && said.includes('$24');
  console.log(`\n${said}\n\n${JSON.stringify(result)}`);
  console.log(`${ok ? 'PASSED' : 'FAILED'} with ${model} on ${provider}, ${seconds()}s`);
  process.exitCode = ok ? 0 : 1;
} finally {
  await app.browser.close();
  server.close();
}
