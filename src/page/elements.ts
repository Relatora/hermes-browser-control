import {
  collapse,
  isEditableHtml,
  isInput,
  isSelect,
  isTextArea,
  parentAcross,
  shorten,
  styleOf,
  tagOf,
} from './dom.ts';

/** What the permission gate and the user are told about an element. */
export interface ElementInfo {
  role: string;
  name: string;
  /** Another hint at the purpose: `id`, `name`, `autocomplete` and the like, in one string. */
  hints: string;
  inputType?: string;
  /** Activating it submits the form it belongs to. */
  submitsForm: boolean;
  /** It belongs to a form that only searches or filters. */
  inSearchForm: boolean;
  editable: boolean;
  multiline: boolean;
}

const INTERACTIVE_ROLES = new Set(
  (
    'button link checkbox radio switch tab menuitem menuitemcheckbox menuitemradio option combobox ' +
    'textbox searchbox slider spinbutton treeitem listbox'
  ).split(' '),
);

const INPUT_ROLES: Record<string, string> = {
  button: 'button',
  submit: 'button',
  reset: 'button',
  image: 'button',
  checkbox: 'checkbox',
  radio: 'radio',
  range: 'slider',
  search: 'searchbox',
  file: 'file picker',
  color: 'color picker',
};

export function roleOf(element: Element): string {
  const role = element.getAttribute('role')?.split(' ')[0];
  if (role && INTERACTIVE_ROLES.has(role)) return role;
  if (isInput(element)) return INPUT_ROLES[element.type] ?? 'textbox';
  if (isTextArea(element) || isEditableHtml(element)) return 'textbox';
  switch (tagOf(element)) {
    case 'a':
      return 'link';
    case 'select':
      return 'dropdown';
    default:
      return 'button';
  }
}

export function isInteractive(element: Element): boolean {
  switch (tagOf(element)) {
    case 'a':
      return element.hasAttribute('href') || element.hasAttribute('role');
    case 'input':
      return (element as HTMLInputElement).type !== 'hidden';
    case 'button':
    case 'select':
    case 'textarea':
    case 'summary':
      return true;
  }
  const role = element.getAttribute('role');
  if (role && INTERACTIVE_ROLES.has(role) && role !== 'listbox') return true;
  if (element.hasAttribute('contenteditable') && isEditableHtml(element)) return true;
  if (element.hasAttribute('onclick')) return true;
  return looksClickable(element);
}

/**
 * Many sites build buttons from plain `div`s with a script listener, which cannot be detected. The
 * hand cursor gives them away. Only the outermost element that sets it counts, and only when no
 * proper control is inside, or whole cards would be swallowed into one entry.
 */
function looksClickable(element: Element): boolean {
  if (styleOf(element)?.cursor !== 'pointer') return false;
  const parent = parentAcross(element);
  if (parent && styleOf(parent)?.cursor === 'pointer') return false;
  if (tagOf(element) === 'label') return false;
  return !element.querySelector('a[href],button,input,select,textarea,[role=button],[role=link]');
}

/** A short version of the accessible name computation: the sources that matter in practice. */
export function nameOf(element: Element): string {
  const root = element.getRootNode() as Document | ShadowRoot;
  const labelledBy = (element.getAttribute('aria-labelledby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => root.getElementById?.(id)?.textContent)
    .join(' ');
  const input = isInput(element) ? element : undefined;
  const isButtonInput = input && ['button', 'submit', 'reset'].includes(input.type);
  const isField = (input && !isButtonInput) || isSelect(element) || isTextArea(element);
  const labels = isField
    ? [...((element as HTMLInputElement).labels ?? [])].map((label) => ownText(label)).join(' ')
    : '';
  const candidates = [
    labelledBy,
    element.getAttribute('aria-label'),
    labels,
    isButtonInput ? input.value || (input.type === 'submit' ? 'Submit' : '') : '',
    isField || isEditableHtml(element)
      ? ''
      : ((element as HTMLElement).innerText ?? element.textContent),
    element.getAttribute('alt'),
    element.querySelector('img[alt]')?.getAttribute('alt'),
    element.querySelector('svg title')?.textContent,
    element.getAttribute('placeholder') ?? element.getAttribute('aria-placeholder'),
    element.getAttribute('title'),
    isField ? element.getAttribute('name') : '',
  ];
  return shorten(candidates.map(collapse).find(Boolean) ?? '', 120);
}

/** A label's text without the text of a control nested in it, such as a dropdown's options. */
function ownText(label: Element): string {
  const copy = label.cloneNode(true) as Element;
  for (const control of copy.querySelectorAll('select,textarea,button')) control.remove();
  return collapse(copy.textContent);
}

const SENSITIVE =
  /password|passcode|one-time-code|\bcc-|card.?(number|num|no)\b|\bcv[cv]\b|\bssn\b/i;

/** Fields whose current value must never reach a model. */
export function isSensitiveField(element: Element): boolean {
  return (isInput(element) && element.type === 'password') || SENSITIVE.test(hintsOf(element));
}

function hintsOf(element: Element): string {
  return ['id', 'name', 'autocomplete', 'data-testid', 'formaction']
    .map((attribute) => element.getAttribute(attribute))
    .filter(Boolean)
    .join(' ');
}

export function describeElement(element: Element): ElementInfo {
  const form = (element as HTMLInputElement).form ?? element.closest('form');
  const input = isInput(element) ? element : undefined;
  const editable =
    isTextArea(element) ||
    isEditableHtml(element) ||
    (!!input && roleOf(element).endsWith('box') && input.type !== 'checkbox');
  return {
    role: roleOf(element),
    name: nameOf(element),
    hints: hintsOf(element),
    inputType: input?.type,
    submitsForm: !!form && isSubmitControl(element),
    inSearchForm: isSearch(element, form),
    editable,
    multiline: isTextArea(element) || isEditableHtml(element),
  };
}

function isSubmitControl(element: Element): boolean {
  // A <button> in a form submits unless told otherwise. A click often lands on an icon inside it.
  const control = element.closest('button,input');
  if (!control) return false;
  const type: string = (control as HTMLButtonElement).type;
  return type === 'submit' || type === 'image';
}

/** Searching changes nothing, so it should not need approval each time. */
function isSearch(element: Element, form: HTMLFormElement | null): boolean {
  if (element.closest('[role=search],search')) return true;
  if (isInput(element) && element.type === 'search') return true;
  if (!form) return roleOf(element) === 'searchbox';
  // A POST form can change something, whatever it calls itself.
  if ((form.getAttribute('method') ?? 'get').toLowerCase() !== 'get') return false;
  return !!form.querySelector('input[type=search],[name=q],[name=query],[name=search],[name=s]');
}
