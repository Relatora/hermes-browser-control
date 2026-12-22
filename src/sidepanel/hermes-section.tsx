import { useEffect, useState } from 'preact/hooks';
import {
  type BridgeSettings,
  type BridgeStatus,
  readBridgeSettings,
  writeBridgeSettings,
} from '../shared/bridge-settings.ts';
import { PointerIcon } from './icons.tsx';
import { Toggle } from './toggle.tsx';

const CONNECTION: Record<BridgeStatus['connection'], string> = {
  off: '',
  searching: 'Waiting for Hermes. It connects when Hermes starts with the browser tools added.',
  connected: 'Connected to Hermes.',
  'wrong-code': 'Hermes has a different pairing code. Copy the code again.',
  replaced:
    'Hermes is connected to another Chrome window or profile. Switch this off and on to use this one.',
};

/** Lets Hermes use this browser from its terminal or app. */
export function HermesSection({ status }: { status?: BridgeStatus }) {
  const [settings, setSettings] = useState<BridgeSettings>();
  useEffect(() => {
    readBridgeSettings().then(setSettings);
  }, []);
  if (!settings) return null;
  const change = (part: Partial<BridgeSettings>) => {
    const next = { ...settings, ...part };
    setSettings(next);
    writeBridgeSettings(next);
  };
  const connection = status?.connection ?? 'off';

  return (
    <section>
      <h2>Hermes</h2>
      <Toggle
        label="Let Hermes use this browser"
        help="From its terminal or app. You are asked for permission here, as always."
        checked={settings.enabled}
        onChange={(enabled) => change({ enabled })}
      />
      {settings.enabled && (
        <>
          <label class="field">
            <span>Pairing code</span>
            <input
              type="password"
              autocomplete="off"
              value={settings.code}
              onInput={({ currentTarget }) => change({ code: currentTarget.value.trim() })}
            />
            <small>
              Run <code>node hermes-browser-bridge.mjs code</code> to see it.{' '}
              <a
                href="https://github.com/Relatora/hermes-browser-control/blob/main/docs/hermes.md"
                target="_blank"
                rel="noreferrer"
              >
                Setup guide
              </a>
            </small>
          </label>
          <p role="status" class={connection === 'connected' ? 'check-ok' : undefined}>
            {settings.code ? CONNECTION[connection] : 'Paste the pairing code to connect.'}
          </p>
        </>
      )}
    </section>
  );
}

/** Shown above the chat while Hermes has the browser, with a way to take it back. */
export function HermesStrip({
  status,
  onPause,
  onResume,
}: {
  status: BridgeStatus;
  onPause: () => void;
  onResume: () => void;
}) {
  if (status.paused) {
    return (
      <div class="strip" role="status">
        <span>Hermes is stopped.</span>
        <button type="button" class="button" onClick={onResume}>
          Let it go on
        </button>
      </div>
    );
  }
  if (!status.active) return null;
  return (
    <div class="strip strip-active" role="status">
      <PointerIcon />
      <span>Hermes is using this browser.</span>
      <button type="button" class="button" onClick={onPause}>
        Stop
      </button>
    </div>
  );
}
