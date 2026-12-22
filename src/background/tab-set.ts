/**
 * The tabs an agent may use: the one it was started on and those it opened. It is never told about
 * any other tab.
 *
 * Kept in session storage, because Chrome stops an idle service worker and its memory with it.
 */
export class TabSet {
  private readonly key: string;

  constructor(owner: string) {
    this.key = `tabs:${owner}`;
  }

  async read(): Promise<{ current?: number; all: number[] }> {
    const stored = await chrome.storage.session.get(this.key);
    const state = stored[this.key] as { current?: number; all: number[] } | undefined;
    if (!state) return { all: [] };
    const open = new Set((await chrome.tabs.query({})).map((tab) => tab.id));
    const all = state.all.filter((id) => open.has(id));
    return { current: all.includes(state.current ?? -1) ? state.current : all.at(-1), all };
  }

  /** Adds the tab if needed and makes it the current one. */
  async use(tabId: number): Promise<void> {
    const { all } = await this.read();
    const next = { current: tabId, all: [...new Set([...all, tabId])] };
    await chrome.storage.session.set({ [this.key]: next });
  }

  async clear(): Promise<void> {
    await chrome.storage.session.remove(this.key);
  }
}
