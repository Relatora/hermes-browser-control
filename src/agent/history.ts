import type { ChatMessage } from '../shared/chat.ts';

/**
 * Fits a conversation into the model's context.
 *
 * Nothing here changes the stored conversation. It produces the shorter copy that is sent.
 */

const PAGE_CONTENT = /<page_content>[\s\S]*<\/page_content>/;
const REMOVED = '(older page content removed)';
/** The current page and the one before it, so the model can tell what its last action changed. */
const PAGES_KEPT = 2;

/** Room for the answer and for the tool descriptions, in tokens. */
const RESERVED_TOKENS = 3200;
/** Outlines are dense with brackets and quotes, so they use more tokens per letter than prose. */
const CHARS_PER_TOKEN = 3.3;
const IMAGE_CHARS = 4000;

export function characterBudget(contextLength: number): number {
  return Math.max(4000, Math.floor((contextLength - RESERVED_TOKENS) * CHARS_PER_TOKEN));
}

function sizeOf(message: ChatMessage): number {
  const calls = message.role === 'assistant' ? JSON.stringify(message.toolCalls).length : 0;
  const image = message.role === 'tool' && message.image ? IMAGE_CHARS : 0;
  return message.content.length + calls + image;
}

const total = (messages: ChatMessage[]) =>
  messages.reduce((sum, message) => sum + sizeOf(message), 0);

export function fitHistory(messages: ChatMessage[], budget: number): ChatMessage[] {
  let fitted = dropOldPages(messages);
  while (total(fitted) > budget) {
    const shorter = dropOldestExchange(fitted);
    if (!shorter) return shortenLargest(fitted, budget);
    fitted = shorter;
  }
  return fitted;
}

function dropOldPages(messages: ChatMessage[]): ChatMessage[] {
  let pages = 0;
  let images = 0;
  return messages
    .toReversed()
    .map((message) => {
      if (message.role !== 'tool') return message;
      const { image, ...rest } = message;
      const keepImage = image && ++images === 1;
      const isPage = PAGE_CONTENT.test(message.content);
      const content =
        isPage && ++pages > PAGES_KEPT
          ? message.content.replace(PAGE_CONTENT, REMOVED)
          : message.content;
      return { ...rest, content, ...(keepImage && { image }) };
    })
    .toReversed();
}

/**
 * Removes the oldest exchange that is safe to lose. The instructions, the user's latest request and
 * the newest step always stay. A tool call and its results go together, since servers reject one
 * without the other.
 */
function dropOldestExchange(messages: ChatMessage[]): ChatMessage[] | undefined {
  const start = messages.findIndex((message) => message.role !== 'system');
  const request = messages.findLastIndex((message) => message.role === 'user');
  if (start < request) {
    // An earlier request, with everything up to the one after it.
    const next = messages.findIndex((message, index) => index > start && message.role === 'user');
    return messages.toSpliced(start, next - start);
  }
  const step = request + 1;
  const nextStep = messages.findIndex(
    (message, index) => index > step && message.role === 'assistant',
  );
  return nextStep < 0 ? undefined : messages.toSpliced(step, nextStep - step);
}

/** The last resort for a page bigger than the whole context: keep the start of it. */
function shortenLargest(messages: ChatMessage[], budget: number): ChatMessage[] {
  const excess = total(messages) - budget;
  const largest = messages.reduce(
    (best, message, index) =>
      message.role === 'tool' && message.content.length > (messages[best]?.content.length ?? 0)
        ? index
        : best,
    -1,
  );
  const target = messages[largest];
  if (!target || excess <= 0) return messages;
  const kept = Math.max(500, target.content.length - excess - 80);
  const content = `${target.content.slice(0, kept)}\n(cut off to fit the model's context)\n</page_content>`;
  return messages.with(largest, { ...target, content } as ChatMessage);
}
