import { useEffect, useState } from 'preact/hooks';
import { createProvider, type ModelInfo } from '../providers/index.ts';
import { PRESETS, type PresetId, providerConfig, type Settings } from '../shared/settings.ts';
import { PointerIcon } from './icons.tsx';
import { withModel } from './model-choice.ts';

const IDEAS = [
  'Summarize this page',
  'Find the contact details on this site',
  'Compare the options on this page in a list',
];

/** The empty chat. Before a model is chosen it looks for one on this computer. */
export function Welcome({
  ready,
  settings,
  onChange,
  onOpenSettings,
  onSuggest,
}: {
  ready: boolean;
  settings: Settings;
  onChange: (settings: Settings) => void;
  onOpenSettings: () => void;
  onSuggest: (text: string) => void;
}) {
  if (!ready) {
    return <FirstModel settings={settings} onChange={onChange} onOpenSettings={onOpenSettings} />;
  }
  return (
    <div class="welcome">
      <PointerIcon />
      <h1>Where to?</h1>
      <p>
        Say what you want done. The agent works in the tab you are looking at, and asks before it
        enters a new site.
      </p>
      <ul class="ideas">
        {IDEAS.map((idea) => (
          <li key={idea}>
            <button type="button" class="link-button" onClick={() => onSuggest(idea)}>
              {idea}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const LOCAL: PresetId[] = ['ollama', 'lmstudio'];

function FirstModel({
  settings,
  onChange,
  onOpenSettings,
}: {
  settings: Settings;
  onChange: (settings: Settings) => void;
  onOpenSettings: () => void;
}) {
  const [found, setFound] = useState<{ preset: PresetId; models: ModelInfo[] }[]>();

  // Looks once, when first shown.
  useEffect(() => {
    const search = LOCAL.map(async (preset) => {
      const models = await createProvider(providerConfig(settings, preset))
        .listModels(AbortSignal.timeout(3000))
        .catch(() => []);
      return { preset, models: models.filter((model) => model.tools !== false) };
    });
    Promise.all(search).then((all) => setFound(all.filter(({ models }) => models.length > 0)));
  }, []);

  return (
    <div class="welcome">
      <PointerIcon />
      <h1>Choose a model</h1>
      {!found && <p>Looking for Ollama and LM Studio on this computer.</p>}
      {found?.length === 0 && (
        <p>
          Nothing found on this computer. Start Ollama or LM Studio and reopen this panel, or
          connect another service.
        </p>
      )}
      {found?.map(({ preset, models }) => (
        <section key={preset} class="found">
          <h2>{PRESETS[preset].name}</h2>
          <ul>
            {models.map((model) => (
              <li key={model.id}>
                <button
                  type="button"
                  class="choice"
                  onClick={() => onChange(withModel({ ...settings, provider: preset }, model))}
                >
                  <span>{model.id}</span>
                  {model.vision && <span class="choice-note">sees images</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <button type="button" class="button" onClick={onOpenSettings}>
        Connect another service
      </button>
    </div>
  );
}
