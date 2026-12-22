/** Real Chrome with the built extension, in a temporary profile. */
import { resolve } from 'node:path';
import puppeteer, { type Browser, type Page, type WebWorker } from 'puppeteer-core';
import { EXTENSION_ID } from '../../src/shared/extension-id.ts';

export class ChromeWithExtension {
  readonly browser: Browser;
  readonly worker: WebWorker;

  private constructor(browser: Browser, worker: WebWorker) {
    this.browser = browser;
    this.worker = worker;
  }

  static async launch(): Promise<ChromeWithExtension> {
    const browser = await puppeteer.launch({
      // Set CHROME_PATH to run the tests in another Chromium browser.
      ...(process.env.CHROME_PATH
        ? { executablePath: process.env.CHROME_PATH }
        : { channel: 'chrome' as const }),
      headless: !process.env.HEADED,
      // Chrome only accepts unpacked extensions from automation over a pipe.
      pipe: true,
      enableExtensions: true,
    });
    await browser.installExtension(resolve(process.env.EXTENSION_PATH ?? 'dist/extension'));
    const target = await browser.waitForTarget(
      (candidate) =>
        candidate.type() === 'service_worker' && candidate.url().includes(EXTENSION_ID),
      { timeout: 10_000 },
    );
    const worker = await target.worker();
    if (!worker) throw new Error('The service worker did not start');
    return new ChromeWithExtension(browser, worker);
  }

  async configure(baseUrl: string): Promise<void> {
    await this.worker.evaluate(async (address) => {
      const custom = {
        baseUrl: address,
        apiKey: '',
        model: 'scripted',
        contextLength: 32_768,
        think: false,
        vision: true,
      };
      await chrome.storage.local.set({
        settings: { provider: 'custom', providers: { custom }, maxSteps: 12 },
      });
    }, baseUrl);
  }

  /** Opens a page and, beside it, a panel that works on it. */
  async open(url: string): Promise<{ page: Page; panel: Panel }> {
    const page = await this.browser.newPage();
    await page.goto(url);
    const tabId = await this.worker.evaluate(
      async (address) => (await chrome.tabs.query({})).find((tab) => tab.url === address)?.id,
      url,
    );
    // In a window of its own, so that both are visible at once, as with a real side panel. Chrome
    // slows down hidden tabs so much that the tests would measure that instead.
    const view = await this.browser.newPage({ type: 'window' });
    await view.setViewport({ width: 400, height: 720 });
    await view.goto(`chrome-extension://${EXTENSION_ID}/sidepanel.html?tab=${tabId}`);
    await view.waitForSelector('.composer textarea:enabled');
    return { page, panel: new Panel(view) };
  }
}

export class Panel {
  readonly view: Page;

  constructor(view: Page) {
    this.view = view;
  }

  async ask(text: string): Promise<void> {
    await this.view.type('.composer textarea', text);
    await this.view.keyboard.press('Enter');
  }

  /** Waits for a permission question and returns its text. */
  async question(): Promise<string> {
    const card = await this.view.waitForSelector('.question', { timeout: 8000 });
    return (await card?.evaluate((element) => (element as HTMLElement).innerText)) ?? '';
  }

  /** Answers the open question and waits until it is gone. */
  async answer(button: string): Promise<void> {
    await this.view.waitForSelector('.question', { timeout: 8000 });
    const before = await this.view.$eval('.question h2', (heading) => heading.id);
    await this.view.locator(`.question ::-p-text(${button})`).click();
    await this.view.waitForFunction(
      (id) => document.querySelector('.question h2')?.id !== id,
      { timeout: 8000 },
      before,
    );
  }

  /** Waits for the run to end and returns the whole conversation as text. */
  async finished(): Promise<string> {
    await this.view.waitForFunction(
      () => document.querySelector('.transcript') && !document.querySelector('.send-button-stop'),
      { timeout: 10_000 },
    );
    return this.view.$eval('.transcript', (element) => (element as HTMLElement).innerText);
  }

  hasQuestion(): Promise<boolean> {
    return this.view.$('.question').then(Boolean);
  }
}
