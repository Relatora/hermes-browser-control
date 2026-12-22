import type { Answer, Question } from '../shared/permissions.ts';

/** Long enough to come back from another window. An unanswered question means no. */
const TIMEOUT_MS = 5 * 60_000;

type Draft = Question extends infer Q ? (Q extends Question ? Omit<Q, 'id'> : never) : never;

/**
 * Holds questions until somebody answers them.
 *
 * It does not know how they are shown. `onChange` gets the open questions each time they change,
 * and the service worker passes them to the side panel or opens a window.
 */
export class Approvals {
  onChange?: (questions: Question[]) => void;
  private readonly open = new Map<
    string,
    { question: Question; settle: (answer: Answer) => void }
  >();

  get questions(): Question[] {
    return [...this.open.values()].map(({ question }) => question);
  }

  ask(draft: Draft): Promise<Answer> {
    const question = { ...draft, id: crypto.randomUUID() } as Question;
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.answer(question.id, 'deny'), TIMEOUT_MS);
      this.open.set(question.id, {
        question,
        settle: (answer) => {
          clearTimeout(timer);
          resolve(answer);
        },
      });
      this.onChange?.(this.questions);
    });
  }

  answer(id: string, answer: Answer): void {
    const entry = this.open.get(id);
    if (!entry) return; // Already answered, in another window or by the timeout.
    this.open.delete(id);
    entry.settle(answer);
    this.onChange?.(this.questions);
  }

  /** Says no to everything one client is waiting for, when it is stopped. */
  cancel(client: Question['client']): void {
    for (const { question } of [...this.open.values()]) {
      if (question.client === client) this.answer(question.id, 'deny');
    }
  }
}
