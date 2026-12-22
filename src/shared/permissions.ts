/** Per-site rules and the questions asked about them. Shared by the service worker and the UI. */

/** Kinds of consequential action, from routine to never automatic. */
export type Risk = 'submit' | 'send' | 'delete' | 'purchase' | 'secret';

/** The kinds that a site can be switched to do without asking. The other two have no switch. */
export const AUTOMATABLE = ['submit', 'send', 'delete'] as const satisfies Risk[];
export type AutomatableRisk = (typeof AUTOMATABLE)[number];

export const isAutomatable = (risk: Risk): risk is AutomatableRisk =>
  (AUTOMATABLE as readonly Risk[]).includes(risk);

export interface SiteRule {
  /** `always` skips the site question from now on. `ask` asks once per browser session. */
  access: 'always' | 'ask';
  automatic: Record<AutomatableRisk, boolean>;
}

export const DEFAULT_RULE: SiteRule = {
  access: 'ask',
  automatic: { submit: false, send: false, delete: false },
};

/** Who is asking: the chat in the side panel, or Hermes through the bridge. */
export type Client = 'panel' | 'hermes';

export type Question = { id: string; client: Client; origin: string } & (
  | { kind: 'site' }
  | {
      kind: 'action';
      risk: Risk;
      /** What will happen, such as `Click the button "Send"`. */
      summary: string;
      /** The exact text or address involved. */
      detail?: string;
    }
);

/** `always` stores the choice for the site. `once` covers this session or this one action. */
export type Answer = 'once' | 'always' | 'deny';

const RULES_KEY = 'sites';
const SESSION_KEY = 'sessionSites';

export async function readRules(): Promise<Record<string, SiteRule>> {
  const stored = await chrome.storage.local.get(RULES_KEY);
  return (stored[RULES_KEY] as Record<string, SiteRule> | undefined) ?? {};
}

export async function ruleFor(origin: string): Promise<SiteRule> {
  return (await readRules())[origin] ?? DEFAULT_RULE;
}

export async function saveRule(origin: string, rule: SiteRule): Promise<void> {
  await chrome.storage.local.set({ [RULES_KEY]: { ...(await readRules()), [origin]: rule } });
}

/** Forgets everything about a site, including access given for this session. */
export async function forgetSite(origin: string): Promise<void> {
  const { [origin]: _forgotten, ...rest } = await readRules();
  await chrome.storage.local.set({ [RULES_KEY]: rest });
  const session = (await sessionSites()).filter((site) => site !== origin);
  await chrome.storage.session.set({ [SESSION_KEY]: session });
}

export async function sessionSites(): Promise<string[]> {
  const stored = await chrome.storage.session.get(SESSION_KEY);
  return (stored[SESSION_KEY] as string[] | undefined) ?? [];
}

export async function allowForSession(origin: string): Promise<void> {
  const sites = new Set([...(await sessionSites()), origin]);
  await chrome.storage.session.set({ [SESSION_KEY]: [...sites] });
}

export async function mayAccess(origin: string): Promise<boolean> {
  if ((await ruleFor(origin)).access === 'always') return true;
  return (await sessionSites()).includes(origin);
}
