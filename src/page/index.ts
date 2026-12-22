/**
 * The page agent: runs inside the page, in an isolated world the page's own scripts cannot reach.
 *
 * It looks things up and measures them. It does not click or type; the service worker does that
 * with trusted input, at the position found here.
 */

import {
  collapse,
  containsAcross,
  deepActiveElement,
  frameDocument,
  isEditableHtml,
  isInput,
  isSelect,
  isTextArea,
  parentAcross,
  styleOf,
  tagOf,
} from './dom.ts';
import { describeElement, type ElementInfo, nameOf } from './elements.ts';
import { buildOutline } from './outline.ts';

export interface PageOutline {
  url: string;
  title: string;
  lines: string[];
  /** Height of the page in screens, and how many of them are above the view. */
  screens: number;
  scrolledScreens: number;
}

/** A failure is an answer too. The text goes back to the model. */
export type Found<T> = ({ ok: true } & T) | { ok: false; error: string };

const refs = new WeakMap<Element, number>();
const elements = new Map<number, WeakRef<Element>>();
let nextRef = 1;

function refFor(element: Element): number {
  let ref = refs.get(element);
  if (!ref) {
    ref = nextRef++;
    refs.set(element, ref);
    elements.set(ref, new WeakRef(element));
  }
  return ref;
}

function find(ref: number): Element | undefined {
  const element = elements.get(ref)?.deref();
  return element?.isConnected ? element : undefined;
}

const gone = (ref: number) => ({
  ok: false as const,
  error: `Element ${ref} is not on the page any more. Use the numbers from the latest page content.`,
});

const pageAgent = {
  outline(): PageOutline {
    const scroller = mainScroller();
    return {
      url: location.href,
      title: document.title,
      lines: document.body ? buildOutline(document.body, refFor) : [],
      screens: scroller.scrollHeight / Math.max(1, scroller.clientHeight),
      scrolledScreens: scroller.scrollTop / Math.max(1, scroller.clientHeight),
    };
  },

  describe(ref: number): Found<{ info: ElementInfo }> {
    const element = find(ref);
    return element ? { ok: true, info: describeElement(element) } : gone(ref);
  },

  describeFocused(): ElementInfo | undefined {
    const active = deepActiveElement();
    return active && active !== document.body ? describeElement(active) : undefined;
  },

  /** Scrolls the element into view and returns a point where a click will really reach it. */
  async locate(ref: number): Promise<Found<{ x: number; y: number }>> {
    const element = find(ref);
    if (!element) return gone(ref);
    if ((element as HTMLButtonElement).disabled) {
      return { ok: false, error: `Element ${ref} is disabled, so clicking it does nothing.` };
    }
    element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    await nextFrame();

    let blocker: Element | undefined;
    for (const point of pointsOn(element)) {
      const hit = elementAt(point.x, point.y);
      if (!hit) continue;
      // A click on a label or on something inside the element counts as a click on the element.
      if (
        containsAcross(element, hit) ||
        labelsOf(element).some((label) => containsAcross(label, hit))
      ) {
        return { ok: true, ...point };
      }
      blocker = hit;
    }
    if (!blocker) return { ok: false, error: `Element ${ref} has no visible area to click.` };
    const name = nameOf(blocker);
    return {
      ok: false,
      error: `Element ${ref} is covered by ${name ? `"${name.slice(0, 60)}"` : `a <${tagOf(blocker)}>`}. Close or move past that first.`,
    };
  },

  /** Focuses a field and selects its content, or puts the caret at the end to add to it. */
  focusField(ref: number, replace: boolean): Found<object> {
    const element = find(ref) as HTMLElement | undefined;
    if (!element) return gone(ref);
    if (!describeElement(element).editable) {
      return { ok: false, error: `Element ${ref} is not a text field.` };
    }
    if (isInput(element) || isTextArea(element)) {
      if (element.readOnly || element.disabled) {
        return { ok: false, error: `Element ${ref} cannot be edited.` };
      }
      element.focus();
      if (replace) element.select();
      else {
        // Email and number inputs have no caret position to set, and throw.
        try {
          element.setSelectionRange(element.value.length, element.value.length);
        } catch {}
      }
      return { ok: true };
    }
    if (!isEditableHtml(element))
      return { ok: false, error: `Element ${ref} is not a text field.` };
    element.focus();
    const selection = element.ownerDocument.getSelection();
    selection?.selectAllChildren(element);
    if (!replace) selection?.collapseToEnd();
    return { ok: true };
  },

  selectOption(ref: number, wanted: string): Found<{ chosen: string }> {
    const element = find(ref);
    if (!element) return gone(ref);
    if (!isSelect(element)) {
      return { ok: false, error: `Element ${ref} is not a dropdown. Click it to open it instead.` };
    }
    const target = wanted.trim().toLowerCase();
    const options = [...element.options];
    const text = (option: HTMLOptionElement) => collapse(option.textContent).toLowerCase();
    const option =
      options.find((candidate) => text(candidate) === target) ??
      options.find((candidate) => candidate.value.toLowerCase() === target) ??
      options.find((candidate) => text(candidate).includes(target));
    if (!option) {
      const names = options.map((candidate) => collapse(candidate.textContent)).slice(0, 40);
      return { ok: false, error: `No option "${wanted}". The options are: ${names.join(' / ')}` };
    }
    element.value = option.value;
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, chosen: collapse(option.textContent) };
  },

  scroll(
    direction: 'up' | 'down' | 'top' | 'bottom',
    ref?: number | null,
  ): Found<{ moved: boolean }> {
    const start = ref ? find(ref) : undefined;
    if (ref && !start) return gone(ref);
    const scroller = (start && scrollableAround(start)) ?? mainScroller();
    const before = scroller.scrollTop;
    const page = scroller.clientHeight * 0.85;
    const top = {
      up: before - page,
      down: before + page,
      top: 0,
      bottom: scroller.scrollHeight,
    }[direction];
    scroller.scrollTo({ top, behavior: 'instant' });
    return { ok: true, moved: Math.abs(scroller.scrollTop - before) > 1 };
  },

  hasText(text: string): boolean {
    return collapse(document.body?.innerText).toLowerCase().includes(collapse(text).toLowerCase());
  },

  /** Resolves once the page has stopped changing for a moment, or when `limit` runs out. */
  settled(quiet: number, limit: number): Promise<void> {
    return new Promise((resolve) => {
      let timer = setTimeout(finish, quiet);
      const deadline = setTimeout(finish, limit);
      const observer = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(finish, quiet);
      });
      observer.observe(document, { childList: true, subtree: true, attributes: true });
      function finish() {
        observer.disconnect();
        clearTimeout(timer);
        clearTimeout(deadline);
        resolve();
      }
    });
  },
};

export type PageAgent = typeof pageAgent;

/** Hidden tabs do not draw frames, so a timer steps in for them. */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
    setTimeout(resolve, 100);
  });
}

function labelsOf(element: Element): Element[] {
  return [...((element as HTMLInputElement).labels ?? [])];
}

/** The middle of the element first, then points towards its corners, in top-window coordinates. */
function pointsOn(element: Element): { x: number; y: number }[] {
  const offset = frameOffset(element);
  // A link that wraps over two lines has a middle that belongs to neither. Use its first line.
  const rect = [...element.getClientRects()].find((box) => box.width > 1 && box.height > 1);
  if (!rect) return [];
  return [
    [0.5, 0.5],
    [0.2, 0.5],
    [0.8, 0.5],
    [0.5, 0.2],
    [0.5, 0.8],
  ].map(([x = 0, y = 0]) => ({
    x: offset.x + rect.left + rect.width * x,
    y: offset.y + rect.top + rect.height * y,
  }));
}

function frameOffset(element: Element): { x: number; y: number } {
  let x = 0;
  let y = 0;
  let frame = element.ownerDocument.defaultView?.frameElement;
  while (frame) {
    const rect = frame.getBoundingClientRect();
    x += rect.left + frame.clientLeft;
    y += rect.top + frame.clientTop;
    frame = frame.ownerDocument.defaultView?.frameElement;
  }
  return { x, y };
}

/** `elementFromPoint` that keeps going into shadow roots and same-origin iframes. */
function elementAt(x: number, y: number): Element | undefined {
  let root: Document | ShadowRoot = document;
  let hit: Element | undefined;
  for (;;) {
    const next: Element | null = root.elementFromPoint(x, y);
    if (!next || next === hit) return hit;
    hit = next;
    const inner: Document | undefined = tagOf(hit) === 'iframe' ? frameDocument(hit) : undefined;
    if (inner) {
      const rect = hit.getBoundingClientRect();
      x -= rect.left + hit.clientLeft;
      y -= rect.top + hit.clientTop;
      root = inner;
    } else if (hit.shadowRoot) root = hit.shadowRoot;
    else return hit;
  }
}

function canScroll(element: Element): boolean {
  if (element.scrollHeight <= element.clientHeight + 4) return false;
  return /auto|scroll|overlay/.test(styleOf(element)?.overflowY ?? '');
}

function scrollableAround(element: Element): Element | undefined {
  for (let at: Element | undefined = element; at; at = parentAcross(at)) {
    if (canScroll(at)) return at;
  }
  return undefined;
}

/** Many web apps keep the page still and scroll a large panel inside it. */
function mainScroller(): Element {
  const page = document.scrollingElement ?? document.documentElement;
  if (page.scrollHeight > page.clientHeight + 4) return page;
  const middle = elementAt(innerWidth / 2, innerHeight / 2);
  return (middle && scrollableAround(middle)) ?? page;
}

declare global {
  var hermesPageAgent: PageAgent | undefined;
}

// The script is injected before every call. Keep the first copy, since it holds the numbers.
globalThis.hermesPageAgent ??= pageAgent;
