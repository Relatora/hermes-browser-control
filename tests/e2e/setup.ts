/** What every end-to-end test file starts with: its own Chrome, site and model. */
import type { Page } from 'puppeteer-core';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { ChromeWithExtension, type Panel } from './browser.ts';
import { ScriptedModel } from './model.ts';
import { startSite } from './site.ts';

export function useBrowser() {
  const model = new ScriptedModel();
  let site: Awaited<ReturnType<typeof startSite>>;

  const context = {
    model,
    app: undefined as unknown as ChromeWithExtension,
    page: undefined as unknown as Page,
    panel: undefined as unknown as Panel,
    url: (host: string, path: string) => site.url(host, path),
    /** The visible text of an element on the page. */
    text: (selector: string) =>
      context.page.$eval(selector, (element) => element.textContent?.trim() ?? ''),
    /** Opens a page of the test site with a panel beside it. A new host has no permissions yet. */
    open: async (host: string, path: string) => {
      Object.assign(context, await context.app.open(site.url(host, path)));
    },
  };

  beforeAll(async () => {
    [context.app, site] = await Promise.all([
      ChromeWithExtension.launch(),
      startSite(),
      model.start(),
    ]);
    await context.app.configure(model.baseUrl);
  }, 30_000);
  afterEach(async () => {
    const [keep, ...rest] = await context.app.browser.pages();
    await keep?.goto('about:blank');
    await Promise.all(rest.map((open) => open.close().catch(() => {})));
  });
  afterAll(async () => {
    await context.app?.browser.close();
    site?.server.close();
    model.stop();
  });
  return context;
}
