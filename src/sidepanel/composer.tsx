import { useEffect, useRef, useState } from 'preact/hooks';
import { SendIcon, StopIcon } from './icons.tsx';

export function Composer({
  ready,
  running,
  suggestion,
  onSend,
  onStop,
}: {
  ready: boolean;
  running: boolean;
  suggestion: string;
  onSend: (text: string) => void;
  onStop: () => void;
}) {
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!suggestion) return;
    setText(suggestion);
    field.current?.focus();
  }, [suggestion]);

  const send = () => {
    if (!text.trim() || running || !ready) return;
    onSend(text.trim());
    setText('');
  };

  return (
    <form
      class="composer"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <textarea
        ref={field}
        rows={2}
        value={text}
        disabled={!ready}
        aria-label="What should the agent do?"
        placeholder={ready ? 'What should it do on this page?' : 'Choose a model first'}
        onInput={({ currentTarget }) => setText(currentTarget.value)}
        onKeyDown={(event) => {
          // During composition Enter picks a character, for example in Japanese.
          if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
          event.preventDefault();
          send();
        }}
      />
      {running ? (
        <button type="button" class="send-button send-button-stop" onClick={onStop}>
          <StopIcon />
          Stop
        </button>
      ) : (
        <button type="submit" class="send-button" disabled={!text.trim() || !ready}>
          <SendIcon />
          Send
        </button>
      )}
    </form>
  );
}
