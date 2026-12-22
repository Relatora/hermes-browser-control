import type { PageAgent } from '../page/index.ts';
import { ToolError } from './args.ts';

type Method = keyof PageAgent;
type Answer<M extends Method> = Awaited<ReturnType<PageAgent[M]>>;

export interface PageAnswer<T> {
  value: T;
  /** Changes when the tab loads a new document, even at the same address. */
  documentId: string;
}

/** Calls the page agent inside a tab, injecting it first where it is missing. */
export async function callPage<M extends Method>(
  tabId: number,
  method: M,
  ...args: Parameters<PageAgent[M]>
): Promise<PageAnswer<Answer<M>>> {
  const target = { tabId };
  try {
    await chrome.scripting.executeScript({ target, files: ['page-agent.js'] });
    const [frame] = await chrome.scripting.executeScript({
      target,
      func: (name: string, values: unknown[]) =>
        // biome-ignore lint/suspicious/noExplicitAny: the types are checked by callPage itself.
        (globalThis.hermesPageAgent as any)[name](...values),
      // `undefined` cannot be sent, and a missing optional argument means the same as null here.
      args: [method, args.map((arg) => arg ?? null)],
    });
    if (!frame) throw new Error('the page did not answer');
    return { value: frame.result as Answer<M>, documentId: frame.documentId ?? '' };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ToolError(`This page cannot be read (${reason}).`);
  }
}
