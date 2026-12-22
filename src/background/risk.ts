import type { ElementInfo } from '../page/elements.ts';
import type { Risk } from '../shared/permissions.ts';
import type { ActionRequest } from './gate.ts';

/**
 * Judges what an action would lead to, from what the page says about itself.
 *
 * This is a safety net, not a guarantee. A page can label a purchase button "Continue", and labels
 * in languages other than English are only caught by form structure. Where a rule could go either
 * way it asks, since an extra question costs less than an unwanted order.
 */

const PURCHASE = phrase(
  'buy',
  'purchase',
  'pay',
  'check ?out',
  '(?:place|submit|complete|confirm)(?: your| my| the| this)? (?:order|purchase|payment|bid|booking|reservation|transfer)',
  'order now',
  'book (?:now|it)',
  'reserve',
  'subscribe',
  'upgrade',
  'donate',
  'place bid',
  'bid now',
  'start (?:my |your )?(?:free )?trial',
  'send money',
  'transfer',
  'withdraw',
);
const DELETE = phrase(
  'delete',
  'remove',
  'erase',
  'destroy',
  'trash',
  'discard',
  'deactivate',
  'unsubscribe',
  'unfriend',
  'clear (?:all|history|data|everything)',
  'empty (?:trash|bin|cart)',
  '(?:close|cancel)(?: my| your| the| this)? (?:account|order|subscription|membership|booking|appointment|reservation|plan)',
);
const SEND = phrase(
  'send',
  'post',
  'publish',
  'reply',
  'tweet',
  'share',
  'comment',
  'invite',
  'rsvp',
);
const SUBMIT = phrase(
  'submit',
  'save',
  'confirm',
  'apply(?! filter)',
  'sign ?up',
  'register',
  'create account',
  'accept',
  'agree',
  'approve',
  'authori[sz]e',
  'allow',
  'grant',
);

const SECRET =
  /pass(?:word|code|phrase)|one.?time|\botp\b|2fa|verification code|security code|\bpin\b|\bcc-|(?:card|account|routing).?(?:number|num|no)\b|\bcv[cv]\b|\biban\b|\bssn\b|social security|expir(?:y|ation)/i;

const SEARCH = /\b(?:search|find|filter|look ?up)\b/i;

function phrase(...alternatives: string[]): RegExp {
  return new RegExp(`\\b(?:${alternatives.join('|')})\\b`, 'i');
}

/** The kind of consequence an action has, or undefined when it can simply go ahead. */
export function assessRisk(request: ActionRequest): Risk | undefined {
  const { element, dialogMessage } = request;
  if (dialogMessage !== undefined) return riskOfLabel(dialogMessage) ?? 'submit';
  if (request.tool === 'navigate') return riskOfAddress(request.detail ?? '');
  if (request.tool === 'type_text' || request.tool === 'select_option') {
    if (element && isSecret(element)) return 'secret';
  }
  if (request.entersText) return element ? riskOfEnter(element) : 'submit';
  if (request.activates) return element ? riskOfPressing(element) : undefined;
  // What is left of press_key is Delete and Backspace outside a text field.
  if (request.tool === 'press_key') return 'delete';
  return undefined;
}

function isSecret({ inputType, name, hints }: ElementInfo): boolean {
  return inputType === 'password' || SECRET.test(name) || SECRET.test(spaced(hints));
}

function riskOfPressing(element: ElementInfo): Risk | undefined {
  // Moving the caret into a field does nothing yet, whatever the field is called.
  if (element.editable) return undefined;
  // An icon button has no words of its own, so its ID is the next best thing.
  const label = element.name || spaced(element.hints);
  const risk = element.role === 'link' ? riskOfLink(label) : riskOfLabel(label);
  if (risk) return risk;
  return element.submitsForm && !element.inSearchForm ? 'submit' : undefined;
}

function riskOfEnter(element: ElementInfo): Risk | undefined {
  if (element.inSearchForm || SEARCH.test(element.name)) return undefined;
  // In a large text box Enter most often sends a chat message.
  return element.multiline ? 'send' : 'submit';
}

function riskOfLabel(label: string): Risk | undefined {
  if (PURCHASE.test(label)) return 'purchase';
  if (DELETE.test(label)) return 'delete';
  if (SEND.test(label)) return 'send';
  if (SUBMIT.test(label)) return 'submit';
  return undefined;
}

/** Links are mostly headlines. "How to delete a file" is an article, "Delete file" is an action. */
function riskOfLink(label: string): Risk | undefined {
  const start = label.split(/\s+/).slice(0, 3).join(' ');
  const risk = riskOfLabel(start);
  return risk && label.split(/\s+/).length <= 5 ? risk : undefined;
}

/** A plain address can act as well, such as a one-click unsubscribe link. */
function riskOfAddress(address: string): Risk | undefined {
  if (!URL.canParse(address)) return undefined;
  const { pathname, search } = new URL(address);
  return DELETE.test(spaced(`${pathname} ${search}`)) ? 'delete' : undefined;
}

/** Turns `btn-deleteItem_2` into `btn delete Item 2`, so that whole words can be matched. */
function spaced(identifier: string): string {
  // The `cc-` prefix is meaningful as it stands: it marks card fields.
  return `${identifier} ${identifier.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_/?=&.]+/g, ' ')}`;
}

const KEY_VERBS: Record<string, string> = { press_key: 'Press', click: 'Click' };

/** One line for the person deciding. Names from the page are quoted, so they read as such. */
export function summarize({ tool, element, detail, dialogMessage }: ActionRequest): string {
  if (dialogMessage !== undefined) return `Answer OK to the page's question "${dialogMessage}"`;
  const target = element
    ? `the ${element.role}${element.name ? ` "${element.name}"` : ' (it has no label)'}`
    : 'the page';
  switch (tool) {
    case 'navigate':
      return 'Open this address';
    case 'type_text':
      return `Type this into ${target}`;
    case 'select_option':
      return `Choose this in ${target}`;
    case 'press_key':
      return `Press ${detail} in ${target}`;
    default:
      return `${KEY_VERBS[tool] ?? 'Use'} ${target}`;
  }
}
