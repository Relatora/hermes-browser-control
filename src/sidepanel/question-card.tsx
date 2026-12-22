import { useEffect, useRef } from 'preact/hooks';
import { type Answer, isAutomatable, type Question, type Risk } from '../shared/permissions.ts';

const HEADINGS: Record<Risk, string> = {
  submit: 'Submit this?',
  send: 'Send this?',
  delete: 'Delete or remove this?',
  purchase: 'This may cost money. Go ahead?',
  secret: 'Fill in a private field?',
};

const VERBS: Record<Risk, string> = {
  submit: 'submit',
  send: 'send and post',
  delete: 'delete and remove',
  purchase: '',
  secret: '',
};

/** Asks the user for permission. The focus goes to the card and not to a button, so a key press
 * meant for something else can't approve anything. */
export function QuestionCard({
  question,
  onAnswer,
}: {
  question: Question;
  onAnswer: (answer: Answer) => void;
}) {
  const card = useRef<HTMLElement>(null);
  useEffect(() => card.current?.focus(), [question.id]);

  const { host, protocol } = new URL(question.origin);
  const site = protocol === 'http:' ? question.origin : host;
  const who = question.client === 'hermes' ? 'Hermes' : 'The agent';
  const isSite = question.kind === 'site';

  return (
    <section class="question" ref={card} tabIndex={-1} aria-labelledby={`q-${question.id}`}>
      <h2 id={`q-${question.id}`}>
        {isSite
          ? `Let ${question.client === 'hermes' ? 'Hermes' : 'the agent'} use ${site}?`
          : HEADINGS[question.risk]}
      </h2>
      {isSite ? (
        <p>
          It can read this site and click and type there as you. It still asks before it submits,
          sends, deletes or buys.
        </p>
      ) : (
        <>
          <p>
            {who} wants to do this on <strong>{site}</strong>:
          </p>
          <p class="question-action">{question.summary}</p>
          {question.detail && <pre class="question-detail">{question.detail}</pre>}
        </>
      )}
      <div class="question-buttons">
        <button type="button" class="button button-main" onClick={() => onAnswer('once')}>
          {isSite ? 'Allow for now' : 'Allow once'}
        </button>
        <button type="button" class="button" onClick={() => onAnswer('deny')}>
          Don't allow
        </button>
      </div>
      {isSite && (
        <button type="button" class="link-button" onClick={() => onAnswer('always')}>
          Always allow on this site
        </button>
      )}
      {!isSite && isAutomatable(question.risk) && (
        <button type="button" class="link-button" onClick={() => onAnswer('always')}>
          Always {VERBS[question.risk]} on {site} without asking
        </button>
      )}
    </section>
  );
}
