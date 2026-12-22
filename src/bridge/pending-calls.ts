import type { ToolResult } from '../shared/tools.ts';

/** An approval can take five minutes. The call has to outlive it. */
const CALL_TIMEOUT_MS = 6 * 60_000;

/** Calls that were sent on and wait for their result. */
export class PendingCalls {
  private readonly calls = new Map<string, (result: ToolResult) => void>();

  add(id: string): Promise<ToolResult> {
    return new Promise((resolve) => {
      const timer = setTimeout(
        () => this.settle(id, failure('The browser did not answer in time.')),
        CALL_TIMEOUT_MS,
      );
      this.calls.set(id, (result) => {
        clearTimeout(timer);
        resolve(result);
      });
    });
  }

  settle(id: string, result: ToolResult): void {
    this.calls.get(id)?.(result);
    this.calls.delete(id);
  }

  failAll(reason: string): void {
    for (const id of [...this.calls.keys()]) this.settle(id, failure(reason));
  }
}

export const failure = (text: string): ToolResult => ({ text, isError: true });
