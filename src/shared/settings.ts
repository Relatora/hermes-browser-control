import type { ProviderConfig, ProviderKind } from '../providers/types.ts';

export interface Preset {
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  /** Whether an API key is needed, possible, or pointless. */
  key: 'required' | 'optional' | 'none';
  keyHelp?: string;
  contextLength: number;
}

/** The services offered in Settings. Everything about them can be changed there. */
export const PRESETS = {
  ollama: {
    name: 'Ollama',
    kind: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    key: 'none',
    contextLength: 16_384,
  },
  lmstudio: {
    name: 'LM Studio',
    kind: 'lmstudio',
    baseUrl: 'http://127.0.0.1:1234',
    key: 'optional',
    contextLength: 16_384,
  },
  hermes: {
    name: 'Hermes Agent',
    kind: 'hermes',
    baseUrl: 'http://127.0.0.1:8642',
    key: 'required',
    keyHelp: 'The API_SERVER_KEY from your Hermes .env file.',
    contextLength: 128_000,
  },
  openai: {
    name: 'OpenAI',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    key: 'required',
    contextLength: 128_000,
  },
  openrouter: {
    name: 'OpenRouter',
    kind: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    key: 'required',
    contextLength: 128_000,
  },
  custom: {
    name: 'Other (OpenAI-compatible)',
    kind: 'openai',
    baseUrl: '',
    key: 'optional',
    contextLength: 32_768,
  },
} as const satisfies Record<string, Preset>;

export type PresetId = keyof typeof PRESETS;
export const PRESET_IDS = Object.keys(PRESETS) as PresetId[];

export interface ProviderSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
  contextLength: number;
  think: boolean;
  /** Offer the screenshot tool. Set from what the server says when a model is picked. */
  vision: boolean;
}

export interface Settings {
  provider: PresetId;
  providers: Record<PresetId, ProviderSettings>;
  maxSteps: number;
}

export const DEFAULT_SETTINGS: Settings = {
  provider: 'ollama',
  providers: Object.fromEntries(
    PRESET_IDS.map((id) => {
      const { baseUrl, contextLength } = PRESETS[id];
      return [id, { baseUrl, apiKey: '', model: '', contextLength, think: false, vision: false }];
    }),
  ) as Record<PresetId, ProviderSettings>,
  maxSteps: 30,
};

const KEY = 'settings';

/** Stored settings over the defaults, so that a setting added in an update has a value. */
export async function readSettings(): Promise<Settings> {
  const stored = (await chrome.storage.local.get(KEY))[KEY] as Partial<Settings> | undefined;
  const providers = Object.fromEntries(
    PRESET_IDS.map((id) => [id, { ...DEFAULT_SETTINGS.providers[id], ...stored?.providers?.[id] }]),
  ) as Record<PresetId, ProviderSettings>;
  return { ...DEFAULT_SETTINGS, ...stored, providers };
}

export async function writeSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [KEY]: settings });
}

export function providerConfig(
  settings: Settings,
  id: PresetId = settings.provider,
): ProviderConfig {
  const { baseUrl, apiKey, model, contextLength, think } = settings.providers[id];
  return { kind: PRESETS[id].kind, baseUrl, apiKey, model, contextLength, think };
}
