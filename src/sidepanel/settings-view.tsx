import { useEffect, useState } from 'preact/hooks';
import { createProvider, type ModelInfo, ProviderError } from '../providers/index.ts';
import { allowModelServer } from '../providers/origin-rule.ts';
import {
  PRESET_IDS,
  PRESETS,
  type Preset,
  type PresetId,
  providerConfig,
  type Settings,
} from '../shared/settings.ts';
import { BackIcon } from './icons.tsx';
import { withModel, withProvider } from './model-choice.ts';
import { SiteList } from './site-list.tsx';

type Check =
  | { state: 'idle' | 'checking' }
  | { state: 'ok'; models: ModelInfo[] }
  | { state: 'failed'; text: string; hint?: string };

export function SettingsView({
  settings,
  onChange,
  onClose,
}: {
  settings: Settings;
  onChange: (settings: Settings) => void;
  onClose: () => void;
}) {
  const id = settings.provider;
  const preset: Preset = PRESETS[id];
  const current = settings.providers[id];
  const [check, setCheck] = useState<Check>({ state: 'idle' });

  async function connect() {
    if (!URL.canParse(current.baseUrl)) {
      setCheck({
        state: 'failed',
        text: 'Enter the full address, starting with http:// or https://.',
      });
      return;
    }
    setCheck({ state: 'checking' });
    try {
      await allowModelServer(current.baseUrl);
      const models = await createProvider(providerConfig(settings)).listModels(
        AbortSignal.timeout(10_000),
      );
      setCheck({ state: 'ok', models });
    } catch (error) {
      setCheck({
        state: 'failed',
        text: error instanceof Error ? error.message : String(error),
        hint: error instanceof ProviderError ? error.hint : undefined,
      });
    }
  }

  // Local servers answer at once and cost nothing to ask, so their models are simply there.
  // Only when switching the service.
  useEffect(() => {
    if (preset.key !== 'required' || current.apiKey) connect();
    else setCheck({ state: 'idle' });
  }, [id]);

  const models = check.state === 'ok' ? check.models : [];
  const chosen = models.find((model) => model.id === current.model);

  return (
    <div class="app">
      <header class="bar">
        <button type="button" class="icon-button" aria-label="Back to the chat" onClick={onClose}>
          <BackIcon />
        </button>
        <h1 class="bar-title">Settings</h1>
      </header>
      <main class="scroller settings">
        <section>
          <h2>Model</h2>
          <label class="field">
            <span>Service</span>
            <select
              value={id}
              onChange={({ currentTarget }) =>
                onChange({ ...settings, provider: currentTarget.value as PresetId })
              }
            >
              {PRESET_IDS.map((option) => (
                <option key={option} value={option}>
                  {PRESETS[option].name}
                </option>
              ))}
            </select>
          </label>
          <label class="field">
            <span>Address</span>
            <input
              type="url"
              value={current.baseUrl}
              placeholder="https://example.com/v1"
              onChange={({ currentTarget }) =>
                onChange(withProvider(settings, { baseUrl: currentTarget.value.trim() }))
              }
            />
          </label>
          {preset.key !== 'none' && (
            <label class="field">
              <span>API key{preset.key === 'optional' && ' (if it needs one)'}</span>
              <input
                type="password"
                autocomplete="off"
                value={current.apiKey}
                onChange={({ currentTarget }) =>
                  onChange(withProvider(settings, { apiKey: currentTarget.value.trim() }))
                }
              />
              <small>{preset.keyHelp} Stored on this computer, in this Chrome profile.</small>
            </label>
          )}
          <button
            type="button"
            class="button"
            onClick={connect}
            disabled={check.state === 'checking'}
          >
            {check.state === 'checking' ? 'Connecting' : 'Connect'}
          </button>
          <div role="status">
            {check.state === 'ok' && (
              <p class="check-ok">
                Connected. {models.length} {models.length === 1 ? 'model' : 'models'} available.
              </p>
            )}
            {check.state === 'failed' && (
              <div class="notice notice-problem">
                <p>{check.text}</p>
                {check.hint && <p class="notice-hint">{check.hint}</p>}
              </div>
            )}
          </div>
          <label class="field">
            <span>Model</span>
            <input
              list="models"
              value={current.model}
              placeholder={id === 'hermes' ? 'Chosen in Hermes' : 'Pick or type a name'}
              onChange={({ currentTarget }) => {
                const name = currentTarget.value.trim();
                const known = models.find((model) => model.id === name);
                onChange(withModel(settings, known ?? { id: name }));
              }}
            />
            <datalist id="models">
              {models.map((model) => (
                <option key={model.id} value={model.id} />
              ))}
            </datalist>
          </label>
          {chosen?.tools === false && (
            <p class="notice notice-problem">
              This model is not made for using tools, so it will struggle to operate pages.
            </p>
          )}
          {preset.kind !== 'hermes' && (
            <>
              <label class="field">
                <span>Context length, in tokens</span>
                <input
                  type="number"
                  min={4096}
                  step={1024}
                  value={current.contextLength}
                  onChange={({ currentTarget }) =>
                    onChange(
                      withProvider(settings, {
                        contextLength: Math.max(4096, Number(currentTarget.value) || 4096),
                      }),
                    )
                  }
                />
                <small>
                  {preset.kind === 'lmstudio'
                    ? 'At most what the model is loaded with in LM Studio.'
                    : 'More remembers longer tasks. On your own computer it also takes more memory.'}
                </small>
              </label>
              <Toggle
                label="Let it take screenshots"
                help="Only for models that can see images."
                checked={current.vision}
                onChange={(vision) => onChange(withProvider(settings, { vision }))}
              />
            </>
          )}
          {chosen?.thinking && (
            <Toggle
              label="Let it think before each step"
              help="Slower, but better at harder tasks."
              checked={current.think}
              onChange={(think) => onChange(withProvider(settings, { think }))}
            />
          )}
        </section>

        <section>
          <h2>Agent</h2>
          <label class="field">
            <span>Pause after this many steps</span>
            <input
              type="number"
              min={1}
              max={200}
              value={settings.maxSteps}
              onChange={({ currentTarget }) =>
                onChange({
                  ...settings,
                  maxSteps: Math.min(200, Math.max(1, Number(currentTarget.value) || 30)),
                })
              }
            />
          </label>
        </section>

        <SiteList />
      </main>
    </div>
  );
}

export function Toggle({
  label,
  help,
  checked,
  onChange,
}: {
  label: string;
  help?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label class="toggle">
      <input
        type="checkbox"
        checked={checked}
        onChange={({ currentTarget }) => onChange(currentTarget.checked)}
      />
      <span>
        {label}
        {help && <small>{help}</small>}
      </span>
    </label>
  );
}
