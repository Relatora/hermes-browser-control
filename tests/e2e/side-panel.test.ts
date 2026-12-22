import { describe, expect, it } from 'vitest';
import { EXTENSION_ID } from '../../src/shared/extension-id.ts';
import { Panel } from './browser.ts';
import { on, say, use } from './model.ts';
import { useBrowser } from './setup.ts';

const at = useBrowser();

/** The other tests open the panel as a page. This one opens it the way people do. */
describe('the real side panel', () => {
  it('opens from the toolbar button and works on the tab beside it', async () => {
    const page = await at.app.browser.newPage();
    await page.goto(at.url('toolbar', '/tall'));
    await page.bringToFront();
    const extension = (await at.app.browser.extensions()).get(EXTENSION_ID);
    if (!extension) throw new Error('The extension is not installed');
    await page.triggerExtensionAction(extension);

    const target = await at.app.browser.waitForTarget(
      (candidate) => candidate.url().endsWith('/sidepanel.html'),
      { timeout: 10_000 },
    );
    const view = await target.asPage();
    await view.waitForSelector('.composer textarea:enabled');
    const panel = new Panel(view);
    at.model.play(use('read_page'), on('Far below'), say('Done.'));
    await panel.ask('Press the far button');
    expect(await panel.question()).toContain('toolbar.localhost');
    await panel.answer('Allow for now');
    expect(await panel.finished()).toContain('Done.');
    expect(await page.title()).toBe('BOTTOM');
  });
});
