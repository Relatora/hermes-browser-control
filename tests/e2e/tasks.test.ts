import { describe, expect, it } from 'vitest';
import { on, say, use } from './model.ts';
import { useBrowser } from './setup.ts';

const at = useBrowser();

describe('doing a task', () => {
  it('fills in a page with trusted input, after asking once for the site', async () => {
    await at.open('task', '/shop');
    at.model.play(
      use('read_page'),
      on('Your name', 'type_text', { text: 'Ada' }),
      on('Size', 'select_option', { option: 'large' }),
      on('Gift wrap'),
      on('Add to cart'),
      say('It is in the **cart**.'),
    );
    await at.panel.ask('Put a large one in the cart for Ada');
    expect(await at.panel.question()).toContain('task.localhost');
    await at.panel.answer('Allow for now');
    const said = await at.panel.finished();
    expect(said).toContain('It is in the cart.');
    expect(await at.text('#log')).toBe('In cart, trusted=true, name=Ada, size=Large, gift=true.');
  });

  it('reaches into shadow roots and iframes', async () => {
    await at.open('nested', '/nested');
    at.model.play(use('read_page'), on('In shadow'), on('In frame'), say('ok'));
    await at.panel.ask('Press both');
    await at.panel.answer('Allow for now');
    await at.panel.finished();
    expect(await at.page.title()).toBe('nested shadow frame');
  });

  it('replaces text in a rich editor, and follows a link into a new tab', async () => {
    await at.open('editor', '/editor');
    at.model.play(
      use('read_page'),
      on('Body', 'type_text', { text: 'new words' }),
      on('Open in new tab'),
      say('ok'),
    );
    await at.panel.ask('Edit, then open the link');
    await at.panel.answer('Allow for now');
    await at.panel.finished();
    expect(await at.text('#doc')).toBe('new words');
    expect(at.model.heard).toContain('opened a new tab');
    expect(at.model.heard).toContain('# Thanks');
  });

  it('scrolls to what it clicks', async () => {
    await at.open('tall', '/tall');
    at.model.play(use('read_page'), on('Far below'), say('ok'));
    await at.panel.ask('Press the far button');
    await at.panel.answer('Allow for now');
    await at.panel.finished();
    expect(await at.page.title()).toBe('BOTTOM');
  });

  it('shows the model a screenshot', async () => {
    await at.open('picture', '/shop');
    at.model.play(use('screenshot'), say('Nice.'));
    await at.panel.ask('How does it look?');
    await at.panel.answer('Allow for now');
    await at.panel.finished();
    expect(at.model.heard).toContain('data:image/jpeg;base64,/9j/');
  });

  it('is told when something covers the element', async () => {
    await at.open('covered', '/covered');
    at.model.play(use('read_page'), on('Target'), on('Close banner'), on('Target'), say('ok'));
    await at.panel.ask('Press Target');
    await at.panel.answer('Allow for now');
    const said = await at.panel.finished();
    expect(said).toContain('is covered by');
    expect(await at.page.title()).toBe('HIT');
  });
});

describe('stopping', () => {
  it('stops while the model is thinking, and while a question is open', async () => {
    await at.open('stop', '/shop');
    at.model.play(say('Too late.'));
    at.model.delay = 5000;
    await at.panel.ask('Think');
    await at.panel.view.waitForSelector('.send-button-stop');
    await at.panel.view.click('.send-button-stop');
    expect(await at.panel.finished()).toContain('Stopped.');

    at.model.play(use('read_page'), say('Too late.'));
    await at.panel.ask('Read');
    await at.panel.question();
    await at.panel.view.click('.send-button-stop');
    const said = await at.panel.finished();
    expect(said).not.toContain('Too late.');
    expect(await at.panel.hasQuestion()).toBe(false);
  });

  it('stops when the user cancels the debugging bar in Chrome', async () => {
    await at.open('bar', '/shop');
    // The first click attaches the debugger, which is when the bar appears.
    at.model.play(use('read_page'), on('Gift wrap'), on('Buy now'), say('Too late.'));
    await at.panel.ask('Buy it');
    await at.panel.answer('Allow for now');
    expect(await at.panel.question()).toContain('Buy now');
    // The bar is part of Chrome's own window, out of reach for tests. This is the event it causes.
    await at.app.worker.evaluate(async (address) => {
      const tab = (await chrome.tabs.query({})).find(({ url }) => url === address);
      const event = chrome.debugger.onDetach as unknown as {
        dispatch(source: { tabId?: number }, reason: string): void;
      };
      event.dispatch({ tabId: tab?.id }, 'canceled_by_user');
    }, at.page.url());
    const said = await at.panel.finished();
    expect(said).not.toContain('Too late.');
    expect(await at.panel.hasQuestion()).toBe(false);
    expect(await at.text('#log')).toBe('');
  });
});
