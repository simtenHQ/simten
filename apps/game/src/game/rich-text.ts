/**
 * The little markup the game's own copy uses, read once for every place that
 * shows it: `**words**` in bold, and lines starting `1. `, `2. ` and so on as
 * a numbered list. Everything else, line breaks included, is plain text.
 *
 * The copy is ours, but it's still never read as HTML: each renderer builds
 * its elements from these pieces.
 */

/** A run of text, bold or not. */
export interface Span {
  text: string;
  bold: boolean;
}

/** Text as written, line breaks kept, or a numbered list of one line per item. */
export type Block = { kind: 'text'; spans: Span[] } | { kind: 'list'; items: Span[][] };

const ITEM = /^\d+\.\s+/;

/** `text` with each `**part**` in bold. */
export function spansOf(text: string): Span[] {
  return text
    .split('**')
    .map((part, i) => ({ text: part, bold: i % 2 === 1 }))
    .filter((s) => s.text !== '');
}

/**
 * `text` as blocks. The line breaks next to a list are dropped, since the
 * list starts and ends its own lines; a blank line elsewhere is kept.
 */
export function blocksOf(text: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  const flush = () => {
    const written = lines.join('\n').replace(/^\n+|\n+$/g, '');
    if (written) blocks.push({ kind: 'text', spans: spansOf(written) });
    lines = [];
  };
  for (const line of text.split('\n')) {
    const item = ITEM.exec(line);
    if (!item) {
      lines.push(line);
      continue;
    }
    flush();
    const last = blocks.at(-1);
    const spans = spansOf(line.slice(item[0].length));
    if (last?.kind === 'list') last.items.push(spans);
    else blocks.push({ kind: 'list', items: [spans] });
  }
  flush();
  return blocks;
}
