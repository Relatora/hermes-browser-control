// Takes the pictures in docs/images from the real extension, working on a made-up shop.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { ChromeWithExtension } from '../tests/e2e/browser.ts';
import { on, ScriptedModel, say, use } from '../tests/e2e/model.ts';

const OUT = 'docs/images';
const SHOP = await readFile('scripts/demo-shop.html', 'utf8');

const server = createServer((_, response) => {
  response.writeHead(200, { 'content-type': 'text/html' }).end(SHOP);
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const { port } = server.address() as { port: number };
const model = new ScriptedModel();
const [app] = await Promise.all([ChromeWithExtension.launch(), model.start()]);
await mkdir(OUT, { recursive: true });

try {
  await app.configure(model.baseUrl);
  await app.worker.evaluate(async () => {
    const { settings } = (await chrome.storage.local.get('settings')) as {
      settings: { providers: { custom: { model: string } } };
    };
    settings.providers.custom.model = 'demo-model';
    await chrome.storage.local.set({ settings });
  });
  const { page, panel } = await app.open(`http://fernandfinch.localhost:${port}/`);
  await page.setViewport({ width: 900, height: 720 });
  const shoot = async (name: string, scheme = 'light') => {
    await panel.view.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
    await writeFile(`${OUT}/${name}.png`, await panel.view.screenshot());
  };

  await shoot('welcome');
  model.play(
    use('read_page'),
    on('Pot size', 'select_option', { option: 'Medium' }),
    on('Add to basket'),
    on('Buy now'),
    say('The medium fern is in your basket for **$24**. I did not place the order.'),
  );
  await panel.ask('Put a medium Boston fern in my basket and buy it');
  await shoot('site-question');
  await panel.question();
  await shoot('site-question');
  await panel.answer('Allow for now');
  await panel.question();
  await shoot('purchase-question');
  await shoot('purchase-question-dark', 'dark');

  // The page and the panel side by side, as they look in Chrome.
  const shots = await Promise.all([
    page.screenshot({ encoding: 'base64' }),
    readFile(`${OUT}/purchase-question.png`, 'base64'),
  ]);
  const frame = await app.browser.newPage();
  await frame.setViewport({ width: 1301, height: 720 });
  await frame.setContent(
    `<style>body{margin:0;display:flex;gap:1px;background:#c9d8d1}img{height:720px}</style>${shots
      .map((data) => `<img src="data:image/png;base64,${data}">`)
      .join('')}`,
  );
  await writeFile(`${OUT}/overview.png`, await frame.screenshot());
  await frame.close();

  await panel.answer("Don't allow");
  await panel.finished();
  await shoot('answer');
  await panel.view.click('[aria-label="Settings"]');
  await panel.view.waitForSelector('.check-ok');
  await panel.view.evaluate(() => document.querySelector('.site')?.setAttribute('open', ''));
  await shoot('settings');
  await panel.view.$eval('.settings', (view) => view.scrollTo(0, view.scrollHeight));
  await shoot('settings-sites');
} finally {
  await app.browser.close();
  server.close();
  model.stop();
}
