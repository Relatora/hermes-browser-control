import {
  collapse,
  frameDocument,
  isInput,
  isSelect,
  isShown,
  isTextArea,
  renderedChildren,
  shorten,
  styleOf,
  tagOf,
} from './dom.ts';
import { isInteractive, isSensitiveField, nameOf, roleOf } from './elements.ts';

/** Stops runaway pages, such as endless feeds, from building an outline nobody will read. */
const MAX_LINES = 6000;
const SKIPPED = new Set(
  'script style noscript template head svg canvas video audio object embed link meta'.split(' '),
);

/**
 * Describes the page as one line per heading, control or run of text, in reading order.
 *
 * `refFor` hands out the number shown in brackets. It returns the same number for the same element
 * every time, so a number the model saw two steps ago still points at the same thing.
 */
export function buildOutline(root: Element, refFor: (element: Element) => number): string[] {
  const lines: string[] = [];
  let text = '';

  function flush() {
    const line = collapse(text)
      .replace(/^(\| ?)+|( ?\|)+$/g, '')
      .trim();
    text = '';
    if (!line) return;
    // Page text must not be able to pass for a control, so its brackets are made harmless.
    lines.push(shorten(line.replace(/^\[(\d+)\]/, '($1)'), 1500));
  }

  function visit(node: Node) {
    if (lines.length >= MAX_LINES) return;
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const element = node as Element;
    const tag = tagOf(element);
    if (SKIPPED.has(tag) || element.getAttribute('aria-hidden') === 'true' || !isShown(element)) {
      return;
    }
    if (isInteractive(element)) {
      flush();
      lines.push(describeControl(element, refFor(element)));
      return;
    }
    if (/^h[1-6]$/.test(tag) || element.getAttribute('role') === 'heading') {
      flush();
      const level = Number(tag[1]) || Number(element.getAttribute('aria-level')) || 2;
      const heading = nameOf(element);
      if (heading) lines.push(`${'#'.repeat(level)} ${heading}`);
      // Headings often wrap the link that matters, so controls inside them still get a number.
      for (const link of element.querySelectorAll('a[href],button')) visit(link);
      return;
    }
    if (tag === 'img') {
      const alt = collapse(element.getAttribute('alt'));
      if (alt) text += ` (image: ${alt}) `;
      return;
    }
    if (tag === 'iframe' && !frameDocument(element)) {
      flush();
      const source = (element as HTMLIFrameElement).src;
      if (source.startsWith('http')) {
        lines.push(`(embedded content from ${new URL(source).host}, cannot be read)`);
      }
      return;
    }
    if (tag === 'dialog' || /^(alert)?dialog$/.test(element.getAttribute('role') ?? '')) {
      flush();
      lines.push('--- dialog on top of the page ---');
      renderedChildren(element).forEach(visit);
      flush();
      lines.push('--- end of dialog ---');
      return;
    }
    if (tag === 'br') text += ' ';

    // `inline` is what CSS falls back to when nothing sets `display`.
    const isBlock = !(styleOf(element)?.display || 'inline').startsWith('inline');
    const isCell = tag === 'td' || tag === 'th';
    if (isBlock && !isCell) flush();
    renderedChildren(element).forEach(visit);
    if (isCell) text += ' | ';
    else if (isBlock) flush();
  }

  visit(root);
  flush();
  return lines;
}

function describeControl(element: Element, ref: number): string {
  const name = nameOf(element);
  const parts = [`[${ref}] ${roleOf(element)}`, JSON.stringify(name)];
  if (isSensitiveField(element)) {
    parts.push((element as HTMLInputElement).value ? '(filled in, hidden)' : '(empty, sensitive)');
  } else if (isSelect(element)) {
    const selected = element.selectedOptions?.[0]?.textContent;
    parts.push(`value=${JSON.stringify(collapse(selected))}`);
    const options = [...element.options].map((option) => collapse(option.textContent));
    const more = options.length > 20 ? ` and ${options.length - 20} more` : '';
    parts.push(`options: ${options.slice(0, 20).join(' / ')}${more}`);
  } else if (isInput(element) && (element.type === 'checkbox' || element.type === 'radio')) {
    parts.push(element.checked ? '(checked)' : '(not checked)');
  } else if ((isInput(element) && roleOf(element) !== 'button') || isTextArea(element)) {
    if (element.value) parts.push(`value=${JSON.stringify(shorten(collapse(element.value), 200))}`);
  } else if (roleOf(element) === 'textbox') {
    const value = collapse(element.textContent);
    if (value) parts.push(`value=${JSON.stringify(shorten(value, 200))}`);
  }
  for (const [attribute, on, off] of STATES) {
    const value = element.getAttribute(attribute);
    if (value === 'true') parts.push(on);
    else if (value === 'false' && off) parts.push(off);
  }
  if ((element as HTMLButtonElement).disabled) parts.push('(disabled)');
  return parts.join(' ');
}

const STATES: [attribute: string, on: string, off?: string][] = [
  ['aria-expanded', '(open)', '(closed)'],
  ['aria-checked', '(checked)', '(not checked)'],
  ['aria-selected', '(selected)'],
  ['aria-pressed', '(pressed)'],
  ['aria-current', '(current)'],
  ['aria-disabled', '(disabled)'],
];
