import {
  allowForSession,
  type Client,
  isAutomatable,
  mayAccess,
  ruleFor,
  saveRule,
} from '../shared/permissions.ts';
import type { Approvals } from './approvals.ts';
import { type ActionRequest, DeniedError, type Gate } from './gate.ts';
import { assessRisk, summarize } from './risk.ts';

/** Applies the stored rules, and asks where they leave a choice. */
export class PermissionGate implements Gate {
  private readonly client: Client;
  private readonly approvals: Approvals;

  constructor(client: Client, approvals: Approvals) {
    this.client = client;
    this.approvals = approvals;
  }

  async allowSite(origin: string): Promise<void> {
    if (await mayAccess(origin)) return;
    const answer = await this.approvals.ask({ client: this.client, kind: 'site', origin });
    if (answer === 'deny') {
      throw new DeniedError(
        `The user did not allow access to ${origin}. Do not try this site again. Continue without it or explain what you need.`,
        `You did not allow ${origin}.`,
      );
    }
    if (answer === 'always') {
      await saveRule(origin, { ...(await ruleFor(origin)), access: 'always' });
    } else await allowForSession(origin);
  }

  async allowAction(request: ActionRequest): Promise<void> {
    const risk = assessRisk(request);
    if (!risk) return;
    const { origin, detail } = request;
    if (isAutomatable(risk) && (await ruleFor(origin)).automatic[risk]) return;

    const answer = await this.approvals.ask({
      client: this.client,
      kind: 'action',
      origin,
      risk,
      summary: summarize(request),
      // A password must not be put on screen, not even to the person who owns it.
      detail: risk === 'secret' ? undefined : detail,
    });
    if (answer === 'deny') {
      throw new DeniedError(
        `The user declined: ${summarize(request)}. Do not try it another way. Ask what they want instead.`,
        `You declined: ${summarize(request)}.`,
      );
    }
    // The UI offers "always" only where it applies. This is the check that counts.
    if (answer === 'always' && isAutomatable(risk)) {
      const rule = await ruleFor(origin);
      await saveRule(origin, { ...rule, automatic: { ...rule.automatic, [risk]: true } });
    }
  }
}
