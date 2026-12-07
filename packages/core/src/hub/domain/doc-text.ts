import type { Doc, DocBlock, DocCell, DocInline } from '@onart/contracts';

/** Where relative addresses of a source lead: its links (the page of a file) and its pictures (the file itself). */
export interface DocBase {
  /** The folder a relative link is read against. */
  readonly link: string;
  /** The folder a relative picture is read against. */
  readonly image: string;
}

/** The text of a line: marks and links drop out, inline code keeps its backticks, a picture says nothing. */
function inlineText(line: readonly DocInline[]): string {
  return line
    .map((piece): string => {
      switch (piece.t) {
        case 'text':
          return piece.text;
        case 'code':
          return `\`${piece.text}\``;
        case 'break':
          return '\n';
        case 'image':
          return '';
        case 'strong':
        case 'em':
        case 'link':
          return inlineText(piece.children);
      }
    })
    .join('');
}

/** A table row as a line: its cells joined by « · » (an empty cell says nothing). */
const rowLine = (row: readonly DocCell[]): string =>
  row
    .map((cell) => inlineText(cell.children).replaceAll(/\s+/g, ' ').trim())
    .filter((cell) => cell !== '')
    .join(' · ');

/** One list item: its blocks as text, the first line behind the item's mark, the rest under it. */
function itemText(mark: string, blocks: readonly DocBlock[]): string {
  const [first = '', ...rest] = blocks
    .map(oneText)
    .filter((text) => text.trim() !== '')
    .join('\n')
    .split('\n');
  const pad = ' '.repeat(mark.length);
  return [`${mark}${first}`, ...rest.map((line) => (line === '' ? '' : `${pad}${line}`))].join(
    '\n',
  );
}

/** One block as text. */
function oneText(block: DocBlock): string {
  switch (block.t) {
    case 'heading':
    case 'p':
      return inlineText(block.children);
    case 'list':
      return block.items.map((item, index) => itemText(markOf(block, index), item)).join('\n');
    case 'table':
      return block.rows
        .map(rowLine)
        .filter((line) => line !== '')
        .join('\n');
    case 'code':
      return block.text;
    case 'quote':
      return blockText(block.children);
    case 'image':
    case 'rule':
      return '';
  }
}

/** Blocks as text, a blank line between them. */
function blockText(blocks: readonly DocBlock[]): string {
  return blocks
    .map(oneText)
    .filter((text) => text.trim() !== '')
    .join('\n\n');
}

/**
 * A document as plain text, the form agents read and the trigger and usage rules search: paragraphs and headings as
 * lines with a blank line between, list items behind `- ` or `1. `, a table as one line per row (cells joined by
 * « · »), inline code in backticks, links as their text, pictures gone.
 */
export function flattenDoc(doc: Doc): string {
  return blockText(doc)
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim();
}

/** Plain text as a document: paragraphs at blank lines, the lines inside one kept as breaks. */
export function textDoc(text: string): Doc {
  return text
    .replaceAll('\r\n', '\n')
    .split(/\n[ \t]*\n/)
    .flatMap((paragraph): DocBlock[] => {
      const lines = paragraph
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
      return lines.length === 0
        ? []
        : [
            {
              t: 'p',
              children: lines.flatMap((line, index): DocInline[] => [
                ...(index === 0 ? [] : [{ t: 'break' } as const]),
                { t: 'text', text: line },
              ]),
            },
          ];
    });
}

/** The text a line holds, cut at `budget` characters (a text piece is shortened, what follows it dropped). */
function cutInline(line: readonly DocInline[], budget: number): DocInline[] {
  const out: DocInline[] = [];
  let left = budget;
  for (const piece of line) {
    if (left <= 0) {
      break;
    }
    const size = inlineText([piece]).length;
    if (size <= left) {
      out.push(piece);
      left -= size;
    } else if (piece.t === 'text' || piece.t === 'code') {
      out.push({ ...piece, text: piece.text.slice(0, left) });
      break;
    } else if (piece.t === 'strong' || piece.t === 'em' || piece.t === 'link') {
      out.push({ ...piece, children: cutInline(piece.children, left) });
      break;
    }
    // a break or a picture that does not fit ends the line
  }
  return out;
}

/** The block when `parts` (what was kept of it) is not empty. */
const keep = <T extends DocBlock>(block: T, parts: readonly unknown[]): T | undefined =>
  parts.length === 0 ? undefined : block;

/** The part of a block that fits in `budget` characters, or `undefined` when none of it does. */
function cutBlock(block: DocBlock, budget: number): DocBlock | undefined {
  switch (block.t) {
    case 'heading':
    case 'p': {
      const children = cutInline(block.children, budget);
      return keep({ ...block, children }, children);
    }
    case 'code':
      return budget > 0 ? { ...block, text: block.text.slice(0, budget) } : undefined;
    case 'table': {
      const rows = capRows(block.rows, budget);
      return keep({ ...block, rows }, rows);
    }
    case 'list': {
      const items = capItems(block, budget);
      return keep({ ...block, items }, items);
    }
    case 'quote': {
      const children = capBlocks(block.children, budget);
      return keep({ ...block, children }, children);
    }
    default:
      return undefined;
  }
}

/** The mark {@link flattenDoc} puts before item `index` of a list. */
const markOf = (list: Extract<DocBlock, { t: 'list' }>, index: number): string =>
  list.ordered ? `${String(index + 1)}. ` : '- ';

/** The items of a list that fit in `budget` characters: whole ones, then the part of the next that does. */
function capItems(list: Extract<DocBlock, { t: 'list' }>, budget: number): DocBlock[][] {
  const items: DocBlock[][] = [];
  let used = 0;
  for (const [index, item] of list.items.entries()) {
    const mark = markOf(list, index);
    const gap = items.length === 0 ? 0 : 1;
    const size = itemText(mark, item).length + gap;
    if (used + size <= budget) {
      items.push(item);
      used += size;
    } else {
      const part = capBlocks(item, budget - used - gap - mark.length);
      if (part.length > 0) {
        items.push(part);
      }
      break;
    }
  }
  return items;
}

/** The leading rows of a table whose lines ({@link flattenDoc}) fit in `budget` characters. */
function capRows(rows: readonly (readonly DocCell[])[], budget: number): DocCell[][] {
  const kept: DocCell[][] = [];
  let used = 0;
  for (const row of rows) {
    const size = rowLine(row).length;
    const gap = used === 0 ? 0 : 1;
    if (size > 0 && used + gap + size > budget) {
      break;
    }
    kept.push([...row]);
    used += size > 0 ? gap + size : 0;
  }
  return kept;
}

/**
 * The leading blocks of a document whose plain text ({@link flattenDoc}) fits in `max` characters: whole blocks while
 * they fit, then the part of the next one that does (a paragraph's words, a code block's lines, a table's rows).
 */
export function capDoc(doc: Doc, max: number): Doc {
  // The count above misses the indent a list item's later lines take in the text: cut tighter by what went over until it fits.
  let budget = max;
  let out = capBlocks(doc, budget);
  let over = flattenDoc(out).length - max;
  while (over > 0 && budget > 0) {
    budget = Math.max(0, budget - over);
    out = capBlocks(doc, budget);
    over = flattenDoc(out).length - max;
  }
  return out;
}

/** {@link capDoc} for any run of blocks. */
function capBlocks(blocks: readonly DocBlock[], max: number): DocBlock[] {
  const out: DocBlock[] = [];
  let used = 0;
  for (const block of blocks) {
    const size = oneText(block).length + (out.length === 0 ? 0 : 2);
    if (used + size <= max) {
      out.push(block);
      used += size;
    } else {
      const part = cutBlock(block, max - used - (out.length === 0 ? 0 : 2));
      if (part !== undefined) {
        out.push(part);
      }
      break;
    }
  }
  return out;
}
