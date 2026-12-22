import { OpenAiProvider } from './openai.ts';
import type { ProviderConfig } from './types.ts';

/**
 * Hermes Agent through its API server.
 *
 * Hermes is an agent, not a bare model. It runs its own tools and ignores any it is sent, so this
 * provider only carries the conversation. Hermes reaches the browser through the bridge instead.
 */
export class HermesProvider extends OpenAiProvider {
  override readonly runsOurTools = false;

  constructor(config: ProviderConfig) {
    super(config, {
      name: 'Hermes',
      startHint:
        'Start the Hermes gateway with its API server switched on (set API_SERVER_KEY), then try again.',
    });
  }

  protected override get apiRoot(): string {
    return `${this.config.baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '')}/v1`;
  }
}
