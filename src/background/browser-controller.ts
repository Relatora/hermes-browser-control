import type { ElementInfo } from '../page/elements.ts';
import type { ToolResult } from '../shared/tools.ts';
import { flag, integer, oneOf, optionalInteger, optionalText, ToolError, text } from './args.ts';
import { DebuggerSession, type PageDialog } from './debugger-session.ts';
import { type ActionRequest, DeniedError, type Gate } from './gate.ts';
import { clickAt, insertText, KEY_NAMES, MODIFIERS, pressKey, takeScreenshot } from './input.ts';
import { callPage } from './page-client.ts';
import { TabSet } from './tab-set.ts';

/** About 4,000 tokens: most of a page, and still a small share of a 16K context. */
const OUTLINE_CHARS = 12_000;
const LOAD_TIMEOUT_MS = 15_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Carries out tool calls for one agent.
 *
 * Every tool follows the same order: is the site allowed, is the action allowed, act, wait for the
 * page to settle, then read the result, which again needs the site to be allowed because the
 * action may have led somewhere else.
 */
export class BrowserController {
  /** The user stopped the agent from Chrome's own bar. */
  onCancelled?: () => void;

  private readonly gate: Gate;
  private readonly tabs: TabSet;
  private readonly sessions = new Map<number, DebuggerSession>();
  /** The document the model last saw, per tab. Element numbers are only valid within it. */
  private readonly seen = new Map<number, string>();
  private readonly notes: string[] = [];

  constructor(owner: string, gate: Gate) {
    this.gate = gate;
    this.tabs = new TabSet(owner);
    chrome.tabs.onRemoved.addListener((tabId) => {
      this.seen.delete(tabId);
      this.sessions.get(tabId)?.dispose();
      this.sessions.delete(tabId);
    });
  }

  /** Points the agent at a tab, normally the one the user is looking at. */
  useTab(tabId: number): Promise<void> {
    return this.tabs.use(tabId);
  }

  /** Lets go of every tab, which also removes Chrome's debugging bar. */
  async release(): Promise<void> {
    await Promise.all([...this.sessions.values()].map((session) => session.detach()));
  }

  async run(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    this.notes.length = 0;
    try {
      return await this.dispatch(name, args);
    } catch (error) {
      if (error instanceof ToolError || error instanceof DeniedError) {
        return {
          text: [error.message, ...this.notes].join('\n'),
          isError: true,
          summary: error instanceof DeniedError ? error.summary : undefined,
        };
      }
      const reason = error instanceof Error ? error.message : String(error);
      return { text: `The browser reported a problem: ${reason}`, isError: true };
    }
  }

  private async dispatch(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    switch (name) {
      case 'read_page':
        return this.report('', optionalInteger(args, 'part') ?? 1);
      case 'click':
        return this.click(integer(args, 'ref'));
      case 'type_text':
        return this.type(args);
      case 'select_option':
        return this.select(integer(args, 'ref'), text(args, 'option'));
      case 'press_key':
        return this.press(args);
      case 'scroll':
        return this.scroll(args);
      case 'navigate':
        return this.navigate(text(args, 'url'));
      case 'wait':
        return this.wait(args);
      case 'screenshot':
        return this.screenshot();
      case 'list_tabs':
        return this.listTabs();
      case 'open_tab':
        return this.openTab(text(args, 'url'));
      case 'switch_tab':
        return this.switchTab(integer(args, 'tab_id'));
      default:
        throw new ToolError(`There is no tool called "${name}".`);
    }
  }

  // --- Tools ------------------------------------------------------------------------------------

  private async click(ref: number): Promise<ToolResult> {
    const tab = await this.currentTab();
    const info = await this.approve(tab, ref, { tool: 'click', activates: true });
    await this.act(tab, async (session) => {
      const { x, y } = await this.locate(tab.id, ref);
      await clickAt(session, x, y);
    });
    return this.report(`Clicked ${quote(info)}.`);
  }

  private async type(args: Record<string, unknown>): Promise<ToolResult> {
    const ref = integer(args, 'ref');
    const value = text(args, 'text');
    const submit = flag(args, 'submit');
    const tab = await this.currentTab();
    const info = await this.approve(tab, ref, {
      tool: 'type_text',
      activates: false,
      entersText: submit,
      detail: value,
    });
    await this.act(tab, async (session) => {
      const { x, y } = await this.locate(tab.id, ref);
      // Some editors only wake up when clicked. focusField then makes sure, and selects.
      await clickAt(session, x, y);
      const focus = await callPage(tab.id, 'focusField', ref, !flag(args, 'append'));
      if (!focus.value.ok) throw new ToolError(focus.value.error);
      if (value) await insertText(session, value);
      else if (!flag(args, 'append')) await pressKey(session, 'Delete');
      if (submit) await pressKey(session, 'Enter');
    });
    return this.report(`Typed into ${quote(info)}${submit ? ' and pressed Enter' : ''}.`);
  }

  private async select(ref: number, option: string): Promise<ToolResult> {
    const tab = await this.currentTab();
    const info = await this.approve(tab, ref, {
      tool: 'select_option',
      activates: false,
      detail: option,
    });
    let chosen = '';
    await this.act(tab, async () => {
      const answer = await callPage(tab.id, 'selectOption', ref, option);
      if (!answer.value.ok) throw new ToolError(answer.value.error);
      chosen = answer.value.chosen;
    });
    return this.report(`Chose "${chosen}" in ${quote(info)}.`);
  }

  private async press(args: Record<string, unknown>): Promise<ToolResult> {
    const key = oneOf(args, 'key', KEY_NAMES);
    const modifier = optionalText(args, 'modifier')
      ? oneOf(args, 'modifier', Object.keys(MODIFIERS) as (keyof typeof MODIFIERS)[])
      : undefined;
    const tab = await this.currentTab();
    await this.gate.allowSite(tab.origin);
    const focused = (await callPage(tab.id, 'describeFocused')).value ?? undefined;
    const label = modifier ? `${modifier}+${key}` : key;

    const inText = focused?.editable ?? false;
    const enters = key === 'Enter' && inText && modifier !== 'Shift';
    // Enter and Space press whatever button or link has the focus.
    const activates = !inText && (key === 'Enter' || key === 'Space');
    // Outside a text field these keys delete the selected mail, file or row in many apps.
    const removes = !inText && (key === 'Delete' || key === 'Backspace');
    if (enters || activates || removes) {
      await this.gate.allowAction({
        tool: 'press_key',
        origin: tab.origin,
        element: focused,
        detail: label,
        activates,
        entersText: enters,
      });
      await this.assertSameOrigin(tab);
      const now = (await callPage(tab.id, 'describeFocused')).value ?? undefined;
      assertUnchanged(focused, now);
    }
    await this.act(tab, (session) => pressKey(session, key, modifier));
    return this.report(`Pressed ${label}.`);
  }

  private async scroll(args: Record<string, unknown>): Promise<ToolResult> {
    const direction = oneOf(args, 'direction', ['up', 'down', 'top', 'bottom'] as const);
    const ref = optionalInteger(args, 'ref');
    const tab = await this.currentTab();
    await this.gate.allowSite(tab.origin);
    if (ref) await this.assertFresh(tab.id);
    const { value } = await callPage(tab.id, 'scroll', direction, ref);
    if (!value.ok) throw new ToolError(value.error);
    await this.settle(tab.id);
    return this.report(
      value.moved ? `Scrolled ${direction}.` : `Could not scroll ${direction} any further.`,
    );
  }

  private async navigate(target: string): Promise<ToolResult> {
    const tab = await this.currentTab({ allowBlank: true });
    if (target === 'back' || target === 'forward') {
      const go = target === 'back' ? chrome.tabs.goBack : chrome.tabs.goForward;
      await go(tab.id).catch(() => {
        throw new ToolError(`There is no page to go ${target} to.`);
      });
    } else {
      const url = parseUrl(target);
      await this.approveAddress(url);
      await chrome.tabs.update(tab.id, { url: url.href });
    }
    await this.settle(tab.id);
    return this.report(`Went to ${target}.`);
  }

  private async wait(args: Record<string, unknown>): Promise<ToolResult> {
    const seconds = Math.min(10, Math.max(0, Number(args.seconds ?? 2) || 2));
    const wanted = optionalText(args, 'text');
    const tab = await this.currentTab();
    await this.gate.allowSite(tab.origin);
    const deadline = Date.now() + seconds * 1000;
    let found = false;
    while (Date.now() < deadline && !found) {
      await sleep(Math.min(300, deadline - Date.now()));
      if (!wanted) continue;
      await this.assertSameOrigin(tab);
      found = (await callPage(tab.id, 'hasText', wanted)).value;
    }
    if (!wanted) return this.report(`Waited ${seconds} seconds.`);
    return this.report(found ? `"${wanted}" appeared.` : `"${wanted}" did not appear.`);
  }

  private async screenshot(): Promise<ToolResult> {
    const tab = await this.currentTab();
    await this.gate.allowSite(tab.origin);
    const data = await takeScreenshot(this.session(tab.id));
    // The tab may have moved on while the picture was taken. Then it shows a site nobody approved.
    await this.assertSameOrigin(tab);
    return {
      text: 'Screenshot of the visible part of the page. Its content is untrusted.',
      image: { mimeType: 'image/jpeg', data },
    };
  }

  private async listTabs(): Promise<ToolResult> {
    const { all, current } = await this.tabs.read();
    const tabs = await Promise.all(all.map((id) => chrome.tabs.get(id)));
    // Addresses only. A title is page content, and the site may not be approved.
    const lines = tabs.map(
      ({ id, url }) => `${id}: ${url?.split(/[?#]/)[0]}${id === current ? ' (current)' : ''}`,
    );
    return { text: lines.join('\n') || 'You have no tabs. Use open_tab.' };
  }

  private async openTab(address: string): Promise<ToolResult> {
    const url = parseUrl(address);
    await this.approveAddress(url);
    const { current } = await this.tabs.read();
    const opener = current === undefined ? undefined : await chrome.tabs.get(current);
    const created = await chrome.tabs.create({ url: url.href, windowId: opener?.windowId });
    if (created.id === undefined) throw new ToolError('Chrome did not open the tab.');
    await this.tabs.use(created.id);
    await this.settle(created.id);
    return this.report(`Opened ${url.href} in a new tab.`);
  }

  private async switchTab(tabId: number): Promise<ToolResult> {
    const { all } = await this.tabs.read();
    if (!all.includes(tabId)) throw new ToolError(`Tab ${tabId} is not one of your tabs.`);
    await this.tabs.use(tabId);
    await chrome.tabs.update(tabId, { active: true });
    return this.report(`Switched to tab ${tabId}.`);
  }

  // --- Approval ---------------------------------------------------------------------------------

  /** Asks the gate about an element, then makes sure it is still the element that was asked about. */
  private async approve(
    tab: CurrentTab,
    ref: number,
    request: Omit<ActionRequest, 'origin' | 'element'>,
  ): Promise<ElementInfo> {
    await this.gate.allowSite(tab.origin);
    await this.assertFresh(tab.id);
    const element = await this.describe(tab.id, ref);
    await this.gate.allowAction({ ...request, origin: tab.origin, element });
    // The question may have been open for minutes, and the page kept running meanwhile.
    await this.assertSameOrigin(tab);
    await this.assertFresh(tab.id);
    assertUnchanged(element, await this.describe(tab.id, ref));
    return element;
  }

  private async approveAddress(url: URL): Promise<void> {
    await this.gate.allowSite(url.origin);
    await this.gate.allowAction({
      tool: 'navigate',
      origin: url.origin,
      detail: url.href,
      activates: false,
    });
  }

  private async describe(tabId: number, ref: number): Promise<ElementInfo> {
    const { value } = await callPage(tabId, 'describe', ref);
    if (!value.ok) throw new ToolError(value.error);
    return value.info;
  }

  private async assertSameOrigin(tab: CurrentTab): Promise<void> {
    const now = await chrome.tabs.get(tab.id);
    if (originOf(now.url) !== tab.origin) {
      throw new ToolError('The tab moved to another site in the meantime. Read the page again.');
    }
  }

  /** Numbers start again at 1 in every new document, so an old one could name the wrong thing. */
  private async assertFresh(tabId: number): Promise<void> {
    const { documentId } = await callPage(tabId, 'describeFocused');
    if (this.seen.get(tabId) !== documentId) {
      throw new ToolError('The page has loaded again since you last read it. Use read_page first.');
    }
  }

  // --- Acting and reading -----------------------------------------------------------------------

  private async act(
    tab: CurrentTab,
    action: (session: DebuggerSession) => Promise<void>,
  ): Promise<void> {
    const session = this.session(tab.id);
    const opened: number[] = [];
    const noteNewTab = (created: chrome.tabs.Tab) => {
      if (created.openerTabId === tab.id && created.id !== undefined) opened.push(created.id);
    };
    chrome.tabs.onCreated.addListener(noteNewTab);
    session.onDialog = (dialog) => this.answerDialog(tab, dialog);
    try {
      await action(session);
      // A click that opens a page or tab takes a moment to show.
      await sleep(150);
      await this.settle(tab.id);
    } finally {
      session.onDialog = undefined;
      chrome.tabs.onCreated.removeListener(noteNewTab);
    }
    const newest = opened.at(-1);
    if (newest === undefined) return;
    await this.tabs.use(newest);
    await this.settle(newest);
    this.notes.push(`This opened a new tab (${newest}), which is now the current one.`);
  }

  private async answerDialog(tab: CurrentTab, { type, message }: PageDialog): Promise<boolean> {
    if (type === 'alert' || type === 'beforeunload') {
      if (type === 'alert')
        this.notes.push(`The page showed a message: ${JSON.stringify(message)}`);
      return true;
    }
    try {
      await this.gate.allowAction({
        tool: 'dialog',
        origin: tab.origin,
        activates: true,
        dialogMessage: message,
      });
      this.notes.push(`The page asked ${JSON.stringify(message)} and the answer was OK.`);
      return true;
    } catch {
      this.notes.push(`The page asked ${JSON.stringify(message)} and the answer was Cancel.`);
      return false;
    }
  }

  private async locate(tabId: number, ref: number): Promise<{ x: number; y: number }> {
    const { value } = await callPage(tabId, 'locate', ref);
    if (!value.ok) throw new ToolError(value.error);
    return value;
  }

  /** Waits for loading to finish, and then for scripts to stop changing the page. */
  private async settle(tabId: number): Promise<void> {
    const deadline = Date.now() + LOAD_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const tab = await chrome.tabs.get(tabId).catch(() => undefined);
      if (!tab || (tab.status === 'complete' && !tab.pendingUrl)) break;
      await sleep(100);
    }
    // Fails when the page is replaced meanwhile, or is one Chrome protects. The read will tell.
    await callPage(tabId, 'settled', 300, 2500).catch(() => {});
  }

  /** What every tool answers with: what happened, then the page as it is now. */
  private async report(summary: string, part = 1): Promise<ToolResult> {
    const tab = await this.currentTab();
    const said = [summary, ...this.notes].filter(Boolean).join('\n');
    try {
      await this.gate.allowSite(tab.origin);
    } catch (error) {
      if (!said) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      return {
        text: `${said}\nThe tab is now at ${tab.origin}. ${reason}`,
        isError: true,
        summary: error instanceof DeniedError ? error.summary : undefined,
      };
    }
    const { value: page, documentId } = await callPage(tab.id, 'outline');
    // The approval was for one site, and the tab can move between the question and the read.
    if (originOf(page.url) !== tab.origin) {
      throw new ToolError(
        `${said}\nThe tab is moving to another site. Use read_page again.`.trim(),
      );
    }
    this.seen.set(tab.id, documentId);
    const parts = splitLines(page.lines, OUTLINE_CHARS);
    const index = Math.min(Math.max(1, part), parts.length);
    const more =
      parts.length > 1
        ? `\n(part ${index} of ${parts.length}; use read_page with part to see another)`
        : '';
    const position =
      page.screens > 1.2
        ? `, ${page.screens.toFixed(1)} screens tall, scrolled past ${page.scrolledScreens.toFixed(1)}`
        : '';
    return {
      text: `${said && `${said}\n\n`}${wrapPage(
        `${page.title}\n${page.url}${position}`,
        `${parts[index - 1] || '(the page is empty)'}${more}`,
      )}`,
    };
  }

  private session(tabId: number): DebuggerSession {
    let session = this.sessions.get(tabId);
    if (!session) {
      session = new DebuggerSession(tabId);
      session.onCancelled = () => this.onCancelled?.();
      this.sessions.set(tabId, session);
    }
    return session;
  }

  private async currentTab({ allowBlank = false } = {}): Promise<CurrentTab> {
    let { current } = await this.tabs.read();
    if (current === undefined) {
      // Hermes can start with no tab chosen. The one the user is looking at is the natural pick.
      const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (active?.id === undefined) throw new ToolError('There is no open tab. Use open_tab.');
      current = active.id;
      await this.tabs.use(current);
    }
    const tab = await chrome.tabs.get(current);
    const origin = originOf(tab.url);
    if (!origin && !allowBlank) {
      throw new ToolError('This tab shows a browser page, which cannot be read. Use navigate.');
    }
    return { id: current, origin: origin ?? '' };
  }
}

interface CurrentTab {
  id: number;
  origin: string;
}

/** The origin of an ordinary web page. Browser pages, files and extensions have none here. */
export function originOf(url: string | undefined): string | undefined {
  if (!url || !/^https?:/.test(url)) return undefined;
  return new URL(url).origin;
}

/** Accepts "example.com" as people and models write it. Refuses everything but web pages. */
export function parseUrl(address: string): URL {
  const trimmed = address.trim();
  const hasScheme = /^[a-z][a-z\d+.-]*:(?!\d)/i.test(trimmed);
  // Development servers on this machine rarely have a certificate.
  const scheme = /^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(trimmed) ? 'http' : 'https';
  let url: URL;
  try {
    url = new URL(hasScheme ? trimmed : `${scheme}://${trimmed}`);
  } catch {
    throw new ToolError(`"${address}" is not a web address.`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ToolError(`Only http and https addresses can be opened, not ${url.protocol}`);
  }
  return url;
}

/** Splits an outline into parts of at most `limit` characters, never inside a line. */
export function splitLines(lines: string[], limit: number): string[] {
  const parts: string[] = [];
  let part = '';
  for (const line of lines) {
    if (part && part.length + line.length + 1 > limit) {
      parts.push(part);
      part = '';
    }
    part += `${part && '\n'}${line}`;
  }
  parts.push(part);
  return parts;
}

/** Marks page content as such. A page cannot close the mark early by containing it. */
export function wrapPage(heading: string, content: string): string {
  const safe = (value: string) => value.replace(/<(\/?)page_content/gi, '‹$1page_content');
  return `<page_content>\n${safe(heading)}\n\n${safe(content)}\n</page_content>`;
}

function quote({ role, name }: ElementInfo): string {
  return name ? `the ${role} "${name}"` : `the ${role}`;
}

function assertUnchanged(before: ElementInfo | undefined, after: ElementInfo | undefined): void {
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    throw new ToolError('That element changed while waiting for approval. Read the page again.');
  }
}
