import type { ModelInfo } from '../providers/index.ts';
import type { ProviderSettings, Settings } from '../shared/settings.ts';

/** Changes the settings of the current provider. */
export function withProvider(settings: Settings, change: Partial<ProviderSettings>): Settings {
  const { provider, providers } = settings;
  return {
    ...settings,
    providers: { ...providers, [provider]: { ...providers[provider], ...change } },
  };
}

/** Picks a model and takes over what the server says about it. */
export function withModel(settings: Settings, model: ModelInfo): Settings {
  const { contextLength } = settings.providers[settings.provider];
  return withProvider(settings, {
    model: model.id,
    vision: model.vision ?? false,
    think: false,
    // Only ever lowered. A larger context costs memory, so raising it is the user's decision.
    contextLength: Math.min(contextLength, model.contextLength ?? contextLength),
  });
}
