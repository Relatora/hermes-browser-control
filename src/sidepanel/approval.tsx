/** The small window that asks when Hermes needs an answer and no side panel is open. */

import { render } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Question } from '../shared/permissions.ts';
import { Connection } from './connection.ts';
import { QuestionCard } from './question-card.tsx';

function ApprovalWindow() {
  const connection = useMemo(() => new Connection(), []);
  const [question, setQuestion] = useState<Question>();
  useEffect(() => {
    connection.onQuestions = ([next]) => {
      setQuestion(next);
      if (!next) window.close();
    };
    connection.connect();
  }, [connection]);
  return (
    <main class="approval-window">
      {question && (
        <QuestionCard
          question={question}
          onAnswer={(answer) => connection.answer(question.id, answer)}
        />
      )}
    </main>
  );
}

render(<ApprovalWindow />, document.body);
