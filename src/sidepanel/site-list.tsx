import { useEffect, useState } from 'preact/hooks';
import {
  AUTOMATABLE,
  type AutomatableRisk,
  DEFAULT_RULE,
  forgetSite,
  readRules,
  type SiteRule,
  saveRule,
  sessionSites,
} from '../shared/permissions.ts';
import { Toggle } from './settings-view.tsx';

const LABELS: Record<AutomatableRisk, string> = {
  submit: 'Submit forms and save without asking',
  send: 'Send and post without asking',
  delete: 'Delete and remove without asking',
};

/** Every site the agent may use, and what it may finish there by itself. */
export function SiteList() {
  const [rules, setRules] = useState<Record<string, SiteRule>>();

  async function load() {
    const forNow = (await sessionSites()).map((origin) => [origin, DEFAULT_RULE] as const);
    setRules({ ...Object.fromEntries(forNow), ...(await readRules()) });
  }
  // Loads once, then after each change.
  useEffect(() => {
    load();
  }, []);

  const sites = Object.entries(rules ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const save = (origin: string, rule: SiteRule) => saveRule(origin, rule).then(load);

  return (
    <section>
      <h2>Sites</h2>
      <p>Buying things, passwords and card details are always asked about. They have no switch.</p>
      {rules && sites.length === 0 && <p class="empty">Sites you allow will be listed here.</p>}
      {sites.map(([origin, rule]) => (
        <details key={origin} class="site">
          <summary>
            <span class="site-name">{origin.replace(/^https:\/\//, '')}</span>
            <span class="site-access">{describe(rule)}</span>
          </summary>
          <Toggle
            label="Open this site without asking"
            checked={rule.access === 'always'}
            onChange={(always) => save(origin, { ...rule, access: always ? 'always' : 'ask' })}
          />
          {AUTOMATABLE.map((risk) => (
            <Toggle
              key={risk}
              label={LABELS[risk]}
              checked={rule.automatic[risk]}
              onChange={(on) =>
                save(origin, { ...rule, automatic: { ...rule.automatic, [risk]: on } })
              }
            />
          ))}
          <button type="button" class="link-button" onClick={() => forgetSite(origin).then(load)}>
            Forget this site
          </button>
        </details>
      ))}
    </section>
  );
}

function describe({ access, automatic }: SiteRule): string {
  const count = AUTOMATABLE.filter((risk) => automatic[risk]).length;
  if (count > 0) return `${count} automatic`;
  return access === 'always' ? 'always allowed' : 'asks each session';
}
