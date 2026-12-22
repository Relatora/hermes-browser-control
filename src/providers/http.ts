/** Fetch with errors a person can act on, and line-by-line reading of streamed answers. */

/** `message` says what went wrong. `hint` says what to do about it. */
export class ProviderError extends Error {
  readonly hint: string;

  constructor(message: string, hint: string) {
    super(message);
    this.name = 'ProviderError';
    this.hint = hint;
  }
}

export interface ServerDescription {
  name: string;
  baseUrl: string;
  /** Shown when nothing answers at the address. */
  startHint: string;
}

export async function request(
  server: ServerDescription,
  url: string,
  init: RequestInit,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (init.signal?.aborted) throw error;
    // fetch reports "refused", "no such host" and "blocked" alike, as a bare TypeError.
    throw new ProviderError(
      `${server.name} did not answer at ${server.baseUrl}.`,
      server.startHint,
    );
  }
  if (response.ok) return response;

  const detail = await readErrorDetail(response);
  throw new ProviderError(
    `${server.name} returned an error (${response.status}): ${detail}`,
    hintFor(response.status, detail),
  );
}

async function readErrorDetail(response: Response): Promise<string> {
  const body = await response.text().catch(() => '');
  try {
    const { error, message } = JSON.parse(body);
    const text = typeof error === 'string' ? error : (error?.message ?? message);
    if (typeof text === 'string') return text;
  } catch {
    // Not JSON: a proxy page or plain text. Fall through to the raw body.
  }
  return body.trim().slice(0, 300) || response.statusText || 'no details given';
}

function hintFor(status: number, detail: string): string {
  if (/out.of.memory|failed to allocate|unable to allocate/i.test(detail)) {
    return 'There is not enough free memory for this model. Lower the context length, pick a smaller model, or close other programs.';
  }
  if (/context|too long|num_ctx|n_keep|n_ctx/i.test(detail)) {
    return 'The page did not fit. Raise the context length in Settings, or load the model with a larger context.';
  }
  if (status === 401) return 'Check the API key in Settings.';
  if (status === 403) return 'The server refused this extension. Check the API key and address.';
  if (status === 404) return 'Check the address and that the model is installed.';
  if (status === 429)
    return 'You reached a rate or spending limit. Wait a moment, or check your plan.';
  if (/tool/i.test(detail)) return 'This model may not support tools. Try another one.';
  if (status >= 500) return 'The server had a problem. Its own log will say more.';
  return 'Check the provider settings.';
}

/** Yields complete lines from a streamed body, however the network happened to split them. */
export async function* readLines(response: Response): AsyncGenerator<string> {
  if (!response.body) return;
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += value;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? '';
      yield* lines;
    }
    if (pending) yield pending;
  } finally {
    // Runs on early exit too, which tells the server to stop generating.
    await reader.cancel().catch(() => {});
  }
}

/** One server-sent event. `name` is "message" unless the server sent an `event:` line. */
export interface ServerEvent {
  name: string;
  data: string;
}

export async function* readEvents(response: Response): AsyncGenerator<ServerEvent> {
  let name = 'message';
  for await (const line of readLines(response)) {
    if (line === '') name = 'message';
    else if (line.startsWith('event:')) name = line.slice(6).trim();
    else if (line.startsWith('data:')) yield { name, data: line.slice(5).trim() };
  }
}
