import type { ToolCall } from '../shared/chat.ts';
import type { ToolResult } from '../shared/tools.ts';
import type { Entry } from './conversation.ts';
import { PointerIcon } from './icons.tsx';
import { Markdown } from './markdown.tsx';

/**
 * The conversation. Steps are joined by a line, like a route, and the pointer sits on the step that
 * is being taken now.
 */
export function Transcript({
  entries,
  draft,
  running,
  onContinue,
}: {
  entries: Entry[];
  draft: string;
  running: boolean;
  onContinue: () => void;
}) {
  const last = entries.at(-1);
  const working = running && !draft && !(last?.kind === 'step' && !last.result);
  return (
    <div class="transcript">
      {entries.map((entry, index) => (
        <EntryView
          // Entries are only ever added at the end, so the position identifies them.
          key={index}
          entry={entry}
          onContinue={!running && entry === last ? onContinue : undefined}
        />
      ))}
      {draft && (
        <div class="answer">
          <Markdown text={draft} />
        </div>
      )}
      {working && (
        <div class="step step-now">
          <PointerIcon />
          <span class="step-label">Thinking</span>
        </div>
      )}
    </div>
  );
}

function EntryView({ entry, onContinue }: { entry: Entry; onContinue?: () => void }) {
  switch (entry.kind) {
    case 'user':
      return <div class="request">{entry.text}</div>;
    case 'agent':
      return (
        <div class="answer">
          <Markdown text={entry.text} />
        </div>
      );
    case 'remote':
      return (
        <div class="step">
          <span class="step-dot" />
          <span class="step-label">{entry.label}</span>
        </div>
      );
    case 'step':
      return <Step call={entry.call} result={entry.result} />;
    case 'notice':
      return (
        <div class={`notice notice-${entry.tone}`} role="status">
          <p>{entry.text}</p>
          {entry.hint && <p class="notice-hint">{entry.hint}</p>}
          {entry.canContinue && onContinue && (
            <button type="button" class="button" onClick={onContinue}>
              {entry.tone === 'problem' ? 'Try again' : 'Continue'}
            </button>
          )}
        </div>
      );
  }
}

function Step({ call, result }: { call: ToolCall; result?: ToolResult }) {
  if (!result) {
    return (
      <div class="step step-now">
        <PointerIcon />
        <span class="step-label">{describeCall(call)}</span>
      </div>
    );
  }
  const summary =
    result.summary ?? (result.isError ? firstLine(result.text) : describeResult(call, result.text));
  return (
    <details class={`step ${result.isError ? 'step-failed' : ''}`}>
      <summary>
        <span class="step-dot" />
        <span class="step-label">{summary}</span>
      </summary>
      {result.image ? (
        <img
          class="step-image"
          src={`data:${result.image.mimeType};base64,${result.image.data}`}
          alt="What the agent saw"
        />
      ) : (
        <pre class="step-text">{result.text}</pre>
      )}
    </details>
  );
}

const firstLine = (text: string) => text.split('\n', 1)[0] ?? '';

const DOING: Record<string, string> = {
  read_page: 'Reading the page',
  click: 'Clicking',
  type_text: 'Typing',
  select_option: 'Choosing an option',
  press_key: 'Pressing a key',
  scroll: 'Scrolling',
  navigate: 'Opening a page',
  wait: 'Waiting',
  screenshot: 'Taking a screenshot',
  list_tabs: 'Checking its tabs',
  open_tab: 'Opening a tab',
  switch_tab: 'Switching tabs',
};

export function describeCall({ name, args }: ToolCall): string {
  if ((name === 'navigate' || name === 'open_tab') && args.url) return `Opening ${args.url}`;
  return DOING[name] ?? name;
}

/** Results start with what happened, except where the page itself is the result. */
export function describeResult(call: ToolCall, text: string): string {
  switch (call.name) {
    case 'read_page': {
      const title = text.split('\n')[1]?.trim();
      return title ? `Read "${title}"` : 'Read the page';
    }
    case 'screenshot':
      return 'Took a screenshot';
    case 'list_tabs':
      return 'Checked its tabs';
    default:
      return firstLine(text);
  }
}
