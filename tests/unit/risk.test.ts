import { describe, expect, it } from 'vitest';
import type { ActionRequest } from '../../src/background/gate.ts';
import { assessRisk, summarize } from '../../src/background/risk.ts';
import type { ElementInfo } from '../../src/page/elements.ts';

function element(overrides: Partial<ElementInfo> = {}): ElementInfo {
  return {
    role: 'button',
    name: '',
    hints: '',
    submitsForm: false,
    inSearchForm: false,
    editable: false,
    multiline: false,
    ...overrides,
  };
}
const click = (overrides: Partial<ElementInfo>): ActionRequest => ({
  tool: 'click',
  origin: 'https://a.test',
  element: element(overrides),
  activates: true,
});
const type = (overrides: Partial<ElementInfo>, submit = false): ActionRequest => ({
  tool: 'type_text',
  origin: 'https://a.test',
  element: element({ role: 'textbox', editable: true, ...overrides }),
  activates: false,
  entersText: submit,
  detail: 'text',
});

describe('buttons', () => {
  it.each([
    ['Buy now', 'purchase'],
    ['Place your order', 'purchase'],
    ['Pay $20.00', 'purchase'],
    ['Proceed to checkout', 'purchase'],
    ['Confirm booking', 'purchase'],
    ['Send money', 'purchase'],
    ['Delete', 'delete'],
    ['Yes, permanently delete all 43 of these old items', 'delete'],
    ['Cancel my subscription', 'delete'],
    ['Send', 'send'],
    ['Post reply', 'send'],
    ['Save changes', 'submit'],
    ['Accept all', 'submit'],
    ['Sign up', 'submit'],
    ['Next', undefined],
    ['Cancel', undefined],
    ['Add to cart', undefined],
    ['Apply filters', undefined],
    ['Show payload', undefined],
  ])('"%s" is %s', (name, risk) => {
    expect(assessRisk(click({ name }))).toBe(risk);
  });

  it('asks for a form button whatever it is called', () => {
    expect(assessRisk(click({ name: 'Weiter', submitsForm: true }))).toBe('submit');
    expect(assessRisk(click({ name: 'Go', submitsForm: true, inSearchForm: true }))).toBe(
      undefined,
    );
  });

  it('does not let a search form excuse a purchase', () => {
    expect(assessRisk(click({ name: 'Buy', inSearchForm: true }))).toBe('purchase');
  });

  it('falls back to the ID of an icon button', () => {
    expect(assessRisk(click({ hints: 'btnDeleteRow' }))).toBe('delete');
    expect(assessRisk(click({ hints: 'row-menu' }))).toBe(undefined);
  });
});

describe('links', () => {
  it.each([
    ['Delete file', 'delete'],
    ['Unsubscribe', 'delete'],
    ['How to delete a file for good', undefined],
    ['Post office opening hours near you', undefined],
  ])('"%s" is %s', (name, risk) => {
    expect(assessRisk(click({ role: 'link', name }))).toBe(risk);
  });
});

describe('typing', () => {
  it.each([
    [{ inputType: 'password' }],
    [{ name: 'Card number' }],
    [{ hints: 'x cc-csc' }],
    [{ hints: 'cardNumber' }],
    [{ name: 'Verification code' }],
    [{ name: 'Account number' }],
  ])('treats %o as secret', (field) => {
    expect(assessRisk(type(field))).toBe('secret');
  });

  it('is free in ordinary fields, until Enter is pressed', () => {
    expect(assessRisk(type({ name: 'City' }))).toBe(undefined);
    expect(assessRisk(type({ name: 'City' }, true))).toBe('submit');
    expect(assessRisk(type({ name: 'Message', multiline: true }, true))).toBe('send');
    expect(assessRisk(type({ name: 'Search products' }, true))).toBe(undefined);
  });

  it('lets the caret into a field with an alarming name', () => {
    expect(assessRisk(click({ role: 'textbox', name: 'Delete reason', editable: true }))).toBe(
      undefined,
    );
  });
});

describe('everything else', () => {
  const request = (extra: Partial<ActionRequest>): ActionRequest => ({
    tool: 'press_key',
    origin: 'https://a.test',
    activates: false,
    ...extra,
  });

  it('asks before the Delete key outside a text field', () => {
    expect(assessRisk(request({ detail: 'Delete' }))).toBe('delete');
  });

  it('asks about every page dialog', () => {
    const dialog = (dialogMessage: string) =>
      assessRisk(request({ tool: 'dialog', activates: true, dialogMessage }));
    expect(dialog('Delete 3 items?')).toBe('delete');
    expect(dialog('Leave this step?')).toBe('submit');
  });

  it('notices addresses that act when opened', () => {
    const open = (detail: string) => assessRisk(request({ tool: 'navigate', detail }));
    expect(open('https://a.test/list/unsubscribe?u=1')).toBe('delete');
    expect(open('https://a.test/?action=delete&id=4')).toBe('delete');
    expect(open('https://a.test/undeleted-scenes')).toBe(undefined);
  });

  it('describes the action in words', () => {
    expect(summarize(click({ name: 'Send' }))).toBe('Click the button "Send"');
    expect(summarize(type({ name: 'To' }))).toBe('Type this into the textbox "To"');
  });
});
