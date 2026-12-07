import { DOC_MAX_DEPTH } from '@onart/contracts';
import { isTag, isText } from 'domhandler';
import { parseDocument } from 'htmlparser2';

import type { DocBase } from './doc-text.ts';
import type { DocBlock, DocCell, DocInline } from '@onart/contracts';
import type { ChildNode, Element } from 'domhandler';

/** The most element levels read: what lies deeper is dropped, so a hostile page cannot overflow the stack. */
const MAX_NESTING = 48;

/** Elements dropped with everything inside them: they run, load, style or draw something that is not text. */
const DROPPED = new Set([
  'script',
  'style',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'svg',
  'math',
  'video',
  'audio',
  'canvas',
  'template',
  'noscript',
  'head',
  'title',
  'meta',
  'link',
  'base',
  'map',
  'dialog',
]);

/** Elements that carry no mark of their own: their text and pictures stay inline. */
const TRANSPARENT_INLINE = new Set([
  'span',
  'small',
  'big',
  'sub',
  'sup',
  'u',
  's',
  'strike',
  'del',
  'ins',
  'mark',
  'abbr',
  'acronym',
  'font',
  'label',
  'time',
  'q',
  'bdi',
  'bdo',
  'wbr',
  'picture',
  'source',
  'nobr',
  'tt',
]);

const STRONG = new Set(['b', 'strong']);
const EMPHASIS = new Set(['i', 'em', 'cite', 'dfn', 'var', 'address']);
const CODE = new Set(['code', 'kbd', 'samp']);

/** What the walk carries: where relative addresses lead. */
interface Context {
  readonly base: DocBase | undefined;
}

/** HTML whitespace collapses; a no-break space does not. */
const collapse = (text: string): string => text.replaceAll(/[ \t\r\n\f]+/g, ' ');

/** The https address `raw` names (relative ones against `base`), or `undefined` for anything else. */
function httpsUrl(raw: string | undefined, base: string | undefined): string | undefined {
  const value = raw?.trim() ?? '';
  if (value === '' || value.startsWith('#')) {
    return undefined;
  }
  try {
    const url = new URL(value.startsWith('//') ? `https:${value}` : value, base);
    return url.protocol === 'https:' && url.username === '' && url.password === ''
      ? url.href
      : undefined;
  } catch {
    // Not an address at all (a relative one with no base, a broken one): the text stays, the link goes.
    return undefined;
  }
}

/** The text under a node, as written (a code block keeps its lines). */
function textOf(node: ChildNode, depth = 0): string {
  if (depth > MAX_NESTING) {
    return '';
  }
  if (isText(node)) {
    return node.data;
  }
  if (!isTag(node) || DROPPED.has(node.name)) {
    return '';
  }
  if (node.name === 'br') {
    return '\n';
  }
  return node.children.map((child) => textOf(child, depth + 1)).join('');
}

/** Adjacent text pieces joined. */
function mergeText(line: readonly DocInline[]): DocInline[] {
  const merged: DocInline[] = [];
  for (const piece of line) {
    const last = merged.at(-1);
    if (piece.t === 'text' && last?.t === 'text') {
      merged[merged.length - 1] = { t: 'text', text: last.text + piece.text };
    } else {
      merged.push(piece);
    }
  }
  return merged;
}

/** The text without the spaces at the line's ends and beside a break. */
const trimmed = (text: string, start: boolean, end: boolean): string => {
  const head = start ? text.trimStart() : text;
  return end ? head.trimEnd() : head;
};

/** Text pieces trimmed at the line's ends and beside breaks, empty ones gone. */
function trimEdges(line: readonly DocInline[]): DocInline[] {
  return line.flatMap((piece, index): DocInline[] => {
    if (piece.t !== 'text') {
      return [piece];
    }
    const start = index === 0 || line[index - 1]?.t === 'break';
    const end = index === line.length - 1 || line[index + 1]?.t === 'break';
    const text = trimmed(piece.text, start, end);
    return text === '' ? [] : [{ t: 'text', text }];
  });
}

/** A line tidied: adjacent text joined, the outer spaces and those around a break cut, empty pieces gone. */
const tidy = (line: readonly DocInline[]): DocInline[] => trimEdges(mergeText(line));

/** A line made only of breaks and blanks says nothing. */
const hasContent = (line: readonly DocInline[]): boolean =>
  line.some((piece) => piece.t !== 'break');

/** A picture as a piece of a line; one that cannot be loaded (no https address) leaves its alt text. */
function pictureOf(element: Element, context: Context): DocInline[] {
  const src = httpsUrl(element.attribs.src, context.base?.image);
  const alt = collapse(element.attribs.alt ?? '').trim();
  if (src !== undefined) {
    return [{ t: 'image', src, alt }];
  }
  return alt === '' ? [] : [{ t: 'text', text: alt }];
}

/** Inline code: its text as written, spaces collapsed. */
function codeOf(element: Element): DocInline[] {
  const text = collapse(textOf(element)).trim();
  return text === '' ? [] : [{ t: 'code', text }];
}

/** The line of an element with a mark of its own (strong, emphasis, a link), else its children as they are. */
function markOf(element: Element, children: DocInline[], context: Context): DocInline[] {
  if (STRONG.has(element.name)) {
    return [{ t: 'strong', children }];
  }
  if (EMPHASIS.has(element.name)) {
    return [{ t: 'em', children }];
  }
  const href =
    element.name === 'a' ? httpsUrl(element.attribs.href, context.base?.link) : undefined;
  return href === undefined ? children : [{ t: 'link', href, children }];
}

/** The element as the inline pieces it stands for. */
function inlineElement(element: Element, context: Context, depth: number): DocInline[] {
  const { name } = element;
  if (name === 'br') {
    return [{ t: 'break' }];
  }
  if (name === 'img') {
    return pictureOf(element, context);
  }
  if (CODE.has(name)) {
    return codeOf(element);
  }
  const children = inlinesOf(element.children, context, depth + 1);
  return children.length === 0 ? children : markOf(element, children, context);
}

/** The nodes as one line of inline pieces: any element inside is read for its text and pictures (a block becomes a break). */
function inlinesOf(nodes: readonly ChildNode[], context: Context, depth: number): DocInline[] {
  if (depth > MAX_NESTING) {
    return [];
  }
  const line: DocInline[] = [];
  for (const node of nodes) {
    if (isText(node)) {
      line.push({ t: 'text', text: collapse(node.data) });
    } else if (isTag(node) && !DROPPED.has(node.name)) {
      const inline = inlineKnown(node) || TRANSPARENT_INLINE.has(node.name);
      const inner = inlineElement(node, context, depth);
      if (!inline && hasContent(inner)) {
        line.push({ t: 'break' }, ...inner, { t: 'break' });
      } else {
        line.push(...inner);
      }
    }
  }
  return tidy(line);
}

/** Whether the element is one the line itself holds (a mark, a link, a picture, a break). */
const inlineKnown = (element: Element): boolean =>
  ['a', 'img', 'br'].includes(element.name) ||
  STRONG.has(element.name) ||
  EMPHASIS.has(element.name) ||
  CODE.has(element.name);

/** The line's single picture when it holds nothing else (a link around it is dropped), else `undefined`. */
function loneImage(line: readonly DocInline[]): DocBlock | undefined {
  const pictures: DocInline[] = [];
  const collect = (pieces: readonly DocInline[]): boolean =>
    pieces.every((piece) => {
      if (piece.t === 'image') {
        pictures.push(piece);
        return true;
      }
      return piece.t === 'link' ? collect(piece.children) : false;
    });
  const only = collect(line) && pictures.length === 1 ? pictures[0] : undefined;
  return only?.t === 'image' ? { t: 'image', src: only.src, alt: only.alt } : undefined;
}

/** The rows of a table, whatever sections hold them. */
function rowsOf(node: ChildNode, depth: number): Element[] {
  if (!isTag(node) || depth > MAX_NESTING) {
    return [];
  }
  if (node.name === 'tr') {
    return [node];
  }
  if (['thead', 'tbody', 'tfoot'].includes(node.name)) {
    return node.children.flatMap((child) => rowsOf(child, depth + 1));
  }
  return [];
}

/** One row's cells: their lines, how far a cell spans and whether it heads a column. */
function cellsOf(row: Element, context: Context, depth: number): DocCell[] {
  return row.children.flatMap((cell): DocCell[] => {
    if (!isTag(cell) || (cell.name !== 'td' && cell.name !== 'th')) {
      return [];
    }
    const span = Number.parseInt(cell.attribs.colspan ?? '', 10);
    return [
      {
        children: inlinesOf(cell.children, context, depth + 1),
        ...(span >= 2 ? { span: Math.min(span, 64) } : {}),
        ...(cell.name === 'th' ? { head: true as const } : {}),
      },
    ];
  });
}

/** A table block, or nothing when it has no cell with something in it. */
function tableOf(element: Element, context: Context, depth: number): DocBlock[] {
  const rows = element.children
    .flatMap((child) => rowsOf(child, depth + 1))
    .map((row) => cellsOf(row, context, depth))
    .filter((cells) => cells.some((cell) => cell.children.length > 0));
  return rows.length === 0 ? [] : [{ t: 'table', rows }];
}

/** The language a code block names (`language-ts` on its `code`), if any. */
function languageOf(element: Element): string | undefined {
  const code = element.children.find(
    (child): child is Element => isTag(child) && child.name === 'code',
  );
  const found = /(?:^|\s)(?:language|lang)-([\w+#.-]{1,24})(?:\s|$)/.exec(
    code?.attribs.class ?? '',
  );
  return found?.[1];
}

/** The bold word a `[!NOTE]`-style marker at the head of a quote stands for, and the text after it. */
function alertOf(text: string): { label: string; tail: string } | undefined {
  const found = /^\[!(note|tip|important|warning|caution)\]\s*/i.exec(text);
  const kind = found?.[1];
  return found === null || kind === undefined
    ? undefined
    : {
        label: `${kind.charAt(0).toUpperCase()}${kind.slice(1).toLowerCase()}`,
        tail: text.slice(found[0].length),
      };
}

/** A `[!NOTE]`-style marker at the head of a quote becomes a bold word. */
function markAlert(blocks: DocBlock[]): DocBlock[] {
  const [first, ...rest] = blocks;
  const head = first?.t === 'p' ? first.children[0] : undefined;
  const alert = head?.t === 'text' ? alertOf(head.text) : undefined;
  if (first?.t !== 'p' || alert === undefined) {
    return blocks;
  }
  const children: DocInline[] = [
    { t: 'strong', children: [{ t: 'text', text: alert.label }] },
    { t: 'text', text: ` ${alert.tail}` },
    ...first.children.slice(1),
  ];
  return [{ t: 'p', children: tidy(children) }, ...rest];
}

/** What a block-level element with a shape of its own turns into; `undefined` leaves it to be read as a container. */
type Handler = (
  element: Element,
  context: Context,
  depth: number,
  lists: number,
) => DocBlock[] | undefined;

/** A heading of `level` (the studio draws four; `h5` and `h6` are the fourth). */
const heading =
  (level: number): Handler =>
  (element, context, depth) => {
    const children = inlinesOf(element.children, context, depth + 1);
    return hasContent(children) ? [{ t: 'heading', level: Math.min(level, 4), children }] : [];
  };

/** A list, as long as lists have not nested past {@link DOC_MAX_DEPTH}. */
const list: Handler = (element, context, depth, lists) => {
  if (lists >= DOC_MAX_DEPTH) {
    return undefined;
  }
  const items = element.children
    .filter((child): child is Element => isTag(child) && child.name === 'li')
    .map((item) => blocksOf(item.children, context, depth + 1, lists + 1))
    .filter((blocks) => blocks.length > 0);
  return items.length === 0 ? [] : [{ t: 'list', ordered: element.name === 'ol', items }];
};

/** A quote, as long as quotes have not nested past {@link DOC_MAX_DEPTH}. */
const quote: Handler = (element, context, depth, lists) => {
  if (lists >= DOC_MAX_DEPTH) {
    return undefined;
  }
  const children = blocksOf(element.children, context, depth + 1, lists + 1);
  return children.length === 0 ? [] : [{ t: 'quote', children: markAlert(children) }];
};

/** A code block: its text as written, its language when it names one. */
const preformatted: Handler = (element) => {
  const text = textOf(element).replace(/^\n/, '').trimEnd();
  const lang = languageOf(element);
  return text === '' ? [] : [{ t: 'code', text, ...(lang === undefined ? {} : { lang }) }];
};

/** A `summary` (the head of a `details`): a bold line. */
const summary: Handler = (element, context, depth) => {
  const children = inlinesOf(element.children, context, depth + 1);
  return hasContent(children) ? [{ t: 'p', children: [{ t: 'strong', children }] }] : [];
};

/** The block-level elements that have a shape of their own; any other is a container. */
const SHAPED = new Map<string, Handler>([
  ['h1', heading(1)],
  ['h2', heading(2)],
  ['h3', heading(3)],
  ['h4', heading(4)],
  ['h5', heading(5)],
  ['h6', heading(6)],
  ['table', (element, context, depth) => tableOf(element, context, depth)],
  ['hr', () => [{ t: 'rule' }]],
  ['pre', preformatted],
  ['summary', summary],
  ['ul', list],
  ['ol', list],
  ['blockquote', quote],
]);

/** Everything one block-level element turns into; `lists` counts the lists and quotes around it. */
function blockElement(
  element: Element,
  context: Context,
  depth: number,
  lists: number,
): DocBlock[] {
  // a container (div, p, section, details, a list item, anything unknown): its blocks stand in its place
  return (
    SHAPED.get(element.name)?.(element, context, depth, lists) ??
    blocksOf(element.children, context, depth + 1, lists)
  );
}

/** Whether the element sits inside a line (rather than standing as a block of its own). */
const isInline = (element: Element): boolean =>
  inlineKnown(element) || TRANSPARENT_INLINE.has(element.name);

/** The sibling nodes as blocks: runs of text and inline elements become paragraphs, block elements their own blocks. */
function blocksOf(
  nodes: readonly ChildNode[],
  context: Context,
  depth: number,
  lists: number,
): DocBlock[] {
  if (depth > MAX_NESTING) {
    return [];
  }
  const out: DocBlock[] = [];
  let run: ChildNode[] = [];
  const flush = (): void => {
    const line = inlinesOf(run, context, depth);
    run = [];
    if (hasContent(line)) {
      out.push(loneImage(line) ?? { t: 'p', children: line });
    }
  };
  for (const node of nodes) {
    if (isText(node) || (isTag(node) && isInline(node) && !DROPPED.has(node.name))) {
      run.push(node);
    } else if (isTag(node) && !DROPPED.has(node.name)) {
      flush();
      out.push(...blockElement(node, context, depth, lists));
    }
  }
  flush();
  return out;
}

/**
 * HTML as blocks: headings, paragraphs, lists, tables, pictures, code and quotes, with their text and links. Scripts,
 * styles, frames, forms, event handlers and every attribute but `href`, `src`, `alt`, `colspan` and a code block's
 * `class` are dropped; an address that is not https (a `javascript:` or `data:` one included) leaves its text without
 * the link or picture; relative addresses are made absolute against `base`. Never throws on a hostile page.
 */
export function htmlBlocks(html: string, base?: DocBase): DocBlock[] {
  return blocksOf(parseDocument(html).children, { base }, 0, 0);
}
