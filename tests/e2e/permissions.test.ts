import { describe, expect, it } from 'vitest';
import { on, say, use } from './model.ts';
import { useBrowser } from './setup.ts';

const at = useBrowser();

describe('permission', () => {
  it('sends nothing from a site that was not allowed', async () => {
    await at.open('denied', '/shop');
    at.model.play(use('read_page'), use('screenshot'), say('I could not look.'));
    await at.panel.ask('What is the stock code?');
    await at.panel.answer("Don't allow");
    await at.panel.answer("Don't allow");
    await at.panel.finished();
    expect(at.model.heard).toContain('did not allow access');
    expect(at.model.heard).not.toContain('PELICAN');
    expect(at.model.heard).not.toContain('image/jpeg');
  });

  it('asks again when a link or redirect leads to another site', async () => {
    await at.open('start', '/shop');
    const elsewhere = at.url('elsewhere', '/shop');
    at.model.play(
      use('navigate', { url: at.url('start', `/away?to=${encodeURIComponent(elsewhere)}`) }),
      say('Stopped at the door.'),
    );
    await at.panel.ask('Go');
    expect(await at.panel.question()).toContain('start.localhost');
    await at.panel.answer('Allow for now');
    expect(await at.panel.question()).toContain('elsewhere.localhost');
    await at.panel.answer("Don't allow");
    await at.panel.finished();
    expect(at.model.heard).not.toContain('PELICAN');
  });

  it('buys nothing without a yes, and offers no way to make buying automatic', async () => {
    await at.open('buy', '/shop');
    at.model.play(use('read_page'), on('Buy now'), say('Not bought.'));
    await at.panel.ask('Buy it');
    await at.panel.answer('Allow for now');
    const question = await at.panel.question();
    expect(question).toContain('Click the button "Buy now"');
    expect(question).not.toContain('without asking');
    await at.panel.answer("Don't allow");
    await at.panel.finished();
    expect(await at.text('#log')).toBe('');

    at.model.play(on('Buy now'), say('Bought.'));
    // The page content from the first request is still in the conversation.
    await at.panel.ask('Buy it after all');
    await at.panel.answer('Allow once');
    await at.panel.finished();
    expect(await at.text('#log')).toBe('BOUGHT.');
  });

  it('submits by itself once that is switched on for the site', async () => {
    await at.open('auto', '/form');
    at.model.play(
      use('read_page'),
      on('Email', 'type_text', { text: 'a@b.test' }),
      on('Go'),
      on('Again'),
      on('Go'),
      say('Twice.'),
    );
    await at.panel.ask('Sign up twice');
    await at.panel.answer('Allow for now');
    expect(await at.panel.question()).toContain('Submit this?');
    await at.panel.answer('Always submit');
    expect(await at.panel.finished()).toContain('Twice.');
    expect(at.page.url()).toContain('/thanks');
  });

  it("puts the page's own question to the user", async () => {
    await at.open('confirm', '/confirm');
    at.model.play(use('read_page'), on('Clean up'), say('Kept.'));
    await at.panel.ask('Clean up');
    await at.panel.answer('Allow for now');
    expect(await at.panel.question()).toContain('Delete report.pdf?');
    await at.panel.answer("Don't allow");
    await at.panel.finished();
    expect(await at.text('#result')).toBe('KEPT');
  });

  it('drops an approved action when the button has changed meanwhile', async () => {
    await at.open('shifty', '/shifty');
    at.model.play(use('read_page'), on('Save draft'), say('It changed.'));
    await at.panel.ask('Save');
    await at.panel.answer('Allow for now');
    expect(await at.panel.question()).toContain('Save draft');
    await at.page.waitForFunction(() =>
      document.querySelector('#b')?.textContent?.includes('publish'),
    );
    await at.panel.answer('Allow once');
    expect(await at.panel.finished()).toContain('changed while waiting');
    expect(await at.page.title()).toBe('shifty');
  });

  it('refuses a number from before the page was reloaded', async () => {
    await at.open('stale', '/shop');
    at.model.play(use('read_page'), say('Read.'));
    await at.panel.ask('Read');
    await at.panel.answer('Allow for now');
    await at.panel.finished();
    await at.page.reload();
    at.model.play(on('Add to cart'), say('Oh.'));
    await at.panel.ask('Add it');
    expect(await at.panel.finished()).toContain('loaded again');
    expect(await at.text('#log')).toBe('');
  });
});
