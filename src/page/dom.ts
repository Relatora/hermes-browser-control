/**
 * Small DOM helpers for the page agent.
 *
 * Elements may come from a same-origin iframe, where `instanceof HTMLInputElement` is false because
 * the frame has classes of its own. So everything here checks tag names and attributes instead.
 */

export const tagOf = (element: Element) => element.tagName.toLowerCase();

export const isInput = (element: Element): element is HTMLInputElement =>
  tagOf(element) === 'input';
export const isSelect = (element: Element): element is HTMLSelectElement =>
  tagOf(element) === 'select';
export const isTextArea = (element: Element): element is HTMLTextAreaElement =>
  tagOf(element) === 'textarea';

export const isEditableHtml = (element: Element) =>
  (element as HTMLElement).isContentEditable === true ||
  ['', 'true', 'plaintext-only'].includes(element.getAttribute('contenteditable') ?? 'no');

export const collapse = (text: string | null | undefined) =>
  (text ?? '').replace(/\s+/g, ' ').trim();

export const shorten = (text: string, limit: number) =>
  text.length > limit ? `${text.slice(0, limit - 1)}…` : text;

export function styleOf(element: Element): CSSStyleDeclaration | undefined {
  return element.ownerDocument.defaultView?.getComputedStyle(element);
}

/**
 * Whether the element is rendered. Opacity is left out on purpose: styled checkboxes and file
 * pickers are often a transparent input over a drawing, and that input is the thing to click.
 */
export function isShown(element: Element): boolean {
  if (typeof element.checkVisibility === 'function') {
    return element.checkVisibility({ visibilityProperty: true });
  }
  const style = styleOf(element);
  return style?.display !== 'none' && style?.visibility !== 'hidden';
}

/** Child nodes as rendered: through open shadow roots, slots and same-origin iframes. */
export function renderedChildren(element: Element): Node[] {
  if (tagOf(element) === 'iframe') {
    const body = frameDocument(element)?.body;
    return body ? [body] : [];
  }
  if (tagOf(element) === 'slot') {
    const assigned = (element as HTMLSlotElement).assignedNodes?.({ flatten: true }) ?? [];
    if (assigned.length > 0) return assigned;
  }
  return [...(element.shadowRoot ?? element).childNodes];
}

/** The document inside an iframe, or undefined when it belongs to another site. */
export function frameDocument(frame: Element): Document | undefined {
  try {
    return (frame as HTMLIFrameElement).contentDocument ?? undefined;
  } catch {
    return undefined;
  }
}

/** The element above this one, crossing out of shadow roots and iframes. */
export function parentAcross(element: Element): Element | undefined {
  if (element.assignedSlot) return element.assignedSlot;
  if (element.parentElement) return element.parentElement;
  const root = element.getRootNode();
  if ('host' in root) return (root as ShadowRoot).host;
  return element.ownerDocument.defaultView?.frameElement ?? undefined;
}

export function containsAcross(ancestor: Element, element: Element): boolean {
  for (let at: Element | undefined = element; at; at = parentAcross(at)) {
    if (at === ancestor) return true;
  }
  return false;
}

/** The focused element, looking inside shadow roots and iframes. */
export function deepActiveElement(): Element | undefined {
  let active = document.activeElement ?? undefined;
  for (;;) {
    const inner: Element | null | undefined =
      active?.shadowRoot?.activeElement ??
      (active && tagOf(active) === 'iframe' ? frameDocument(active)?.activeElement : undefined);
    if (!inner) return active;
    active = inner;
  }
}
