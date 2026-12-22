import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Approvals } from '../../src/background/approvals.ts';
import { type ActionRequest, DeniedError } from '../../src/background/gate.ts';
import { PermissionGate } from '../../src/background/permission-gate.ts';
import {
  type Answer,
  forgetSite,
  type Question,
  ruleFor,
  saveRule,
} from '../../src/shared/permissions.ts';
import { fakeStorage } from './fake-chrome.ts';

const SITE = 'https://shop.test';
let asked: Question[];
let approvals: Approvals;
let gate: PermissionGate;
let reply: Answer;

const press = (name: string): ActionRequest => ({
  tool: 'click',
  origin: SITE,
  activates: true,
  element: {
    role: 'button',
    name,
    hints: '',
    submitsForm: false,
    inSearchForm: false,
    editable: false,
    multiline: false,
  },
});

beforeEach(() => {
  vi.stubGlobal('chrome', fakeStorage());
  asked = [];
  reply = 'once';
  approvals = new Approvals();
  approvals.onChange = ([question]) => {
    if (!question) return;
    asked.push(question);
    approvals.answer(question.id, reply);
  };
  gate = new PermissionGate('panel', approvals);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('site access', () => {
  it('asks once per session', async () => {
    await gate.allowSite(SITE);
    await gate.allowSite(SITE);
    expect(asked).toHaveLength(1);
    expect((await ruleFor(SITE)).access).toBe('ask');
  });

  it('remembers "always", until the site is forgotten', async () => {
    reply = 'always';
    await gate.allowSite(SITE);
    expect((await ruleFor(SITE)).access).toBe('always');
    await forgetSite(SITE);
    await gate.allowSite(SITE);
    expect(asked).toHaveLength(2);
  });

  it('keeps http and https, and other subdomains, apart', async () => {
    await gate.allowSite(SITE);
    await gate.allowSite('http://shop.test');
    await gate.allowSite('https://pay.shop.test');
    expect(asked).toHaveLength(3);
  });

  it('throws when denied, and asks again next time', async () => {
    reply = 'deny';
    await expect(gate.allowSite(SITE)).rejects.toThrow(DeniedError);
    await expect(gate.allowSite(SITE)).rejects.toThrow(DeniedError);
    expect(asked).toHaveLength(2);
  });
});

describe('actions', () => {
  it('lets harmless ones through without a question', async () => {
    await gate.allowAction(press('Next'));
    expect(asked).toHaveLength(0);
  });

  it('asks each time by default', async () => {
    await gate.allowAction(press('Send'));
    await gate.allowAction(press('Send'));
    expect(asked).toHaveLength(2);
  });

  it('stops asking for the kind that was made automatic, and only that kind', async () => {
    reply = 'always';
    await gate.allowAction(press('Send'));
    await gate.allowAction(press('Send'));
    expect(asked).toHaveLength(1);
    await gate.allowAction(press('Delete'));
    expect(asked).toHaveLength(2);
    expect((await ruleFor(SITE)).automatic).toEqual({ submit: false, send: true, delete: true });
  });

  it('always asks for purchases, even with every switch on and "always" answered', async () => {
    await saveRule(SITE, {
      access: 'always',
      automatic: { submit: true, send: true, delete: true },
    });
    reply = 'always';
    await gate.allowAction(press('Buy now'));
    await gate.allowAction(press('Buy now'));
    expect(asked).toHaveLength(2);
  });

  it('does not repeat a password in the question', async () => {
    await gate.allowAction({
      ...press('Password'),
      tool: 'type_text',
      activates: false,
      detail: 'hunter2',
    });
    expect(JSON.stringify(asked)).not.toContain('hunter2');
  });
});

describe('unanswered questions', () => {
  it('count as no after five minutes', async () => {
    vi.useFakeTimers();
    approvals.onChange = undefined;
    const outcome = expect(gate.allowSite(SITE)).rejects.toThrow(DeniedError);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await outcome;
  });

  it('count as no when that client is stopped, leaving the other client alone', async () => {
    approvals.onChange = undefined;
    const outcome = expect(gate.allowSite(SITE)).rejects.toThrow(DeniedError);
    const hermes = new PermissionGate('hermes', approvals).allowSite(SITE);
    await vi.waitFor(() => expect(approvals.questions).toHaveLength(2));
    approvals.cancel('panel');
    await outcome;
    expect(approvals.questions.map((question) => question.client)).toEqual(['hermes']);
    approvals.answer(approvals.questions[0]?.id ?? '', 'once');
    await hermes;
  });
});
