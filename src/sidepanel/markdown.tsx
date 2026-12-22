import type { ComponentChildren } from 'preact';

/**
 * The part of Markdown that models use in short answers: paragraphs, lists, bold, code and links.
 *
 * Builds elements, never HTML. Images are left as text on purpose: a page could talk the model into
 * an image address that carries your data away as soon as it is shown.
 */
export function Markdown({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}|\n(?=[-*•] |\d+[.)] |#{1,6} )|(?<=^#{1,6} .*)\n/m);
  const output: ComponentChildren[] = [];
  let items: { ordered: boolean; content: string }[] = [];

  const flushList = () => {
    const [first] = items;
    if (!first) return;
    const children = items.map(({ content }, index) => <li key={index}>{inline(content)}</li>);
    output.push(first.ordered ? <ol>{children}</ol> : <ul>{children}</ul>);
    items = [];
  };

  for (const block of blocks) {
    const item = block.match(/^\s*(?:([-*•])|\d+[.)]) ([\s\S]*)$/);
    if (item) {
      items.push({ ordered: !item[1], content: item[2] ?? '' });
      continue;
    }
    flushList();
    const heading = block.match(/^#{1,6} (.*)$/);
    if (heading) output.push(<h3>{inline(heading[1] ?? '')}</h3>);
    else if (block.trim()) output.push(<p>{inline(block)}</p>);
  }
  flushList();
  return <>{output}</>;
}

const INLINE = /(`[^`]+`|\*\*[^*]+\*\*|(?<!!)\[[^\]]+\]\(https?:\/\/[^\s)]+\))/;

function inline(text: string): ComponentChildren[] {
  return text.split(INLINE).map((part, index) => {
    if (index % 2 === 0) return part;
    if (part.startsWith('`')) return <code>{part.slice(1, -1)}</code>;
    if (part.startsWith('**')) return <strong>{part.slice(2, -2)}</strong>;
    const [, label, url] = part.match(/^\[([^\]]+)\]\((.+)\)$/) ?? [];
    return (
      <a href={url} title={url} target="_blank" rel="noreferrer">
        {label}
      </a>
    );
  });
}
