import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { BridgeStatus } from '../shared/bridge-settings.ts';
import type { Question } from '../shared/permissions.ts';
import { PRESETS, readSettings, type Settings, writeSettings } from '../shared/settings.ts';
import { Composer } from './composer.tsx';
import { Connection } from './connection.ts';
import { Conversation, type ConversationState } from './conversation.ts';
import { HermesStrip } from './hermes-section.tsx';
import { PlusIcon, SettingsIcon } from './icons.tsx';
import { QuestionCard } from './question-card.tsx';
import { SettingsView } from './settings-view.tsx';
import { Transcript } from './transcript.tsx';
import { Welcome } from './welcome.tsx';

export function App({ fixedTab }: { fixedTab?: number }) {
  const connection = useMemo(() => new Connection(), []);
  const conversation = useMemo(
    () => new Conversation(connection, fixedTab),
    [connection, fixedTab],
  );
  const [state, setState] = useState<ConversationState>(conversation.state);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [bridge, setBridge] = useState<BridgeStatus>();
  const [settings, setSettings] = useState<Settings>();
  const [showSettings, setShowSettings] = useState(false);
  const [suggestion, setSuggestion] = useState('');

  useEffect(() => {
    conversation.onChange = setState;
    connection.onQuestions = setQuestions;
    connection.onBridge = setBridge;
    connection.connect();
    readSettings().then(setSettings);
  }, [connection, conversation]);

  if (!settings) return null;
  const change = (next: Settings) => {
    setSettings(next);
    writeSettings(next);
  };
  if (showSettings) {
    return (
      <SettingsView
        settings={settings}
        bridge={bridge}
        onChange={change}
        onClose={() => setShowSettings(false)}
      />
    );
  }

  const { model } = settings.providers[settings.provider];
  // Hermes picks its model in its own configuration, so it works without one here.
  const ready = model !== '' || settings.provider === 'hermes';
  const [question] = questions;

  return (
    <div class="app">
      <header class="bar">
        <button type="button" class="model-button" onClick={() => setShowSettings(true)}>
          <span class="model-name">{ready ? model || 'Hermes' : 'No model yet'}</span>
          <span class="model-provider">{PRESETS[settings.provider].name}</span>
        </button>
        <button
          type="button"
          class="icon-button"
          title="New chat"
          aria-label="New chat"
          onClick={() => conversation.clear()}
        >
          <PlusIcon />
        </button>
        <button
          type="button"
          class="icon-button"
          title="Settings"
          aria-label="Settings"
          onClick={() => setShowSettings(true)}
        >
          <SettingsIcon />
        </button>
      </header>

      {bridge && (
        <HermesStrip
          status={bridge}
          onPause={() => connection.pauseHermes()}
          onResume={() => connection.resumeHermes()}
        />
      )}

      <Scroller follow={state}>
        {state.entries.length === 0 ? (
          <Welcome
            ready={ready}
            settings={settings}
            onChange={change}
            onOpenSettings={() => setShowSettings(true)}
            onSuggest={setSuggestion}
          />
        ) : (
          <Transcript
            entries={state.entries}
            draft={state.draft}
            running={state.running && !question}
            onContinue={() => conversation.continue()}
          />
        )}
      </Scroller>

      {question && (
        <QuestionCard
          question={question}
          onAnswer={(answer) => connection.answer(question.id, answer)}
        />
      )}
      <Composer
        ready={ready}
        running={state.running}
        suggestion={suggestion}
        onSend={(text) => conversation.send(text)}
        onStop={() => conversation.stop()}
      />
    </div>
  );
}

/** Follows new content to the bottom, unless the user has scrolled up to read. */
function Scroller({ follow, children }: { follow: unknown; children: preact.ComponentChildren }) {
  const element = useRef<HTMLElement>(null);
  const atEnd = useRef(true);
  // Runs when the content changes.
  useEffect(() => {
    if (atEnd.current && element.current) element.current.scrollTop = element.current.scrollHeight;
  }, [follow]);
  return (
    <main
      class="scroller"
      ref={element}
      onScroll={({ currentTarget: at }) => {
        atEnd.current = at.scrollHeight - at.scrollTop - at.clientHeight < 40;
      }}
    >
      {children}
    </main>
  );
}
