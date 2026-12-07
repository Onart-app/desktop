import { w } from '../../shared/i18n/index.ts';

import type { Doc, DocBlock, DocInline } from '@onart/contracts';

/** The languages a release's notes are written in, under these two headings (`##`), one section each; a language's own name is the same in both trees. */
function sectionHeadings(): { readonly uk: string; readonly en: string } {
  const { uk, en } = w().web.widgets.cSettingsApp.look.language;
  return { uk, en };
}

/** A language heading of the notes: `## Українська` or `## English`. */
function languageHeading(): RegExp {
  const { uk, en } = sectionHeadings();
  return new RegExp(`^##\\s+(${uk}|${en})\\s*$`);
}

/**
 * The part of a release's notes in the device's language: the section under `## Українська` or `## English`. A release that has only the
 * other language's section shows that one (a section beats none); notes with neither heading are shown whole. Text before the first
 * heading belongs to no language and is left out when a section exists.
 */
export function notesFor(notes: string, language: 'uk' | 'en'): string {
  const lines = notes.replaceAll('\r\n', '\n').split('\n');
  const headingPattern = languageHeading();
  const sections = new Map<string, string[]>();
  let current: string[] | undefined;
  for (const line of lines) {
    const heading = headingPattern.exec(line)?.[1];
    if (heading !== undefined) {
      current = [];
      sections.set(heading, current);
    } else {
      current?.push(line);
    }
  }
  if (sections.size === 0) {
    return notes.trim();
  }
  const wanted = sections.get(sectionHeadings()[language]) ?? [...sections.values()][0] ?? [];
  return wanted.join('\n').trim();
}

/** Inline patterns, each tried at every place: code, a link (https only), strong, emphasis. */
const INLINE = [
  { kind: 'code', pattern: /`([^`\n]+)`/ },
  { kind: 'link', pattern: /\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)/ },
  { kind: 'strong', pattern: /\*\*(?=\S)(.+?)\*\*|__(?=\S)(.+?)__/ },
  {
    kind: 'em',
    pattern: /\*(?=[^\s*])(.+?)\*|(?<![\p{L}\p{N}])_(?=[^\s_])(.+?)_(?![\p{L}\p{N}])/u,
  },
] as const;

/** One inline piece found in a text: where it starts, how long its source is, and what it stands for. */
interface Found {
  readonly at: number;
  readonly length: number;
  readonly piece: DocInline;
}

/** The piece a match of the `kind` pattern stands for. */
function pieceOf(kind: (typeof INLINE)[number]['kind'], match: RegExpExecArray): DocInline {
  const inner = match[1] ?? match[2] ?? '';
  if (kind === 'code') {
    return { t: 'code', text: inner };
  }
  if (kind === 'link') {
    return { t: 'link', href: match[2] ?? '', children: inlines(inner) };
  }
  return { t: kind, children: inlines(inner) };
}

/** The first inline piece in `text`, or undefined. */
function nextPiece(text: string): Found | undefined {
  let best: Found | undefined;
  for (const { kind, pattern } of INLINE) {
    const match = pattern.exec(text);
    if (match !== null && (best === undefined || match.index < best.at)) {
      best = { at: match.index, length: match[0].length, piece: pieceOf(kind, match) };
    }
  }
  return best;
}

/** A line of Markdown as inline pieces. Anything that is not one of the four forms (raw HTML included) stays text, drawn as text. */
function inlines(text: string): DocInline[] {
  const out: DocInline[] = [];
  let rest = text;
  for (let found = nextPiece(rest); found !== undefined; found = nextPiece(rest)) {
    if (found.at > 0) {
      out.push({ t: 'text', text: rest.slice(0, found.at) });
    }
    out.push(found.piece);
    rest = rest.slice(found.at + found.length);
  }
  if (rest !== '') {
    out.push({ t: 'text', text: rest });
  }
  return out;
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const FENCE = /^\s*```/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const INDENTED = /^\s/;

/** The heading levels the notes draw: the document's own stop at 4. */
const HEADING_LEVELS = [1, 2, 3, 4] as const;

/** The document being built: finished blocks, the paragraph and the list still open. */
interface Draft {
  readonly blocks: DocBlock[];
  paragraph: string[];
  list: { readonly ordered: boolean; readonly items: DocBlock[][] } | undefined;
}

/** Closes the open paragraph and the open list into blocks. */
function flush(draft: Draft): void {
  if (draft.paragraph.length > 0) {
    draft.blocks.push({ t: 'p', children: inlines(draft.paragraph.join(' ')) });
    draft.paragraph = [];
  }
  if (draft.list !== undefined) {
    draft.blocks.push({ t: 'list', ordered: draft.list.ordered, items: draft.list.items });
    draft.list = undefined;
  }
}

/** A bullet or a numbered item: it joins the open list of its kind (an indented one always does), else starts one. */
function takeItem(draft: Draft, line: string, text: string): void {
  const ordered = NUMBERED.test(line);
  if (draft.list?.ordered !== ordered && !INDENTED.test(line)) {
    flush(draft);
  }
  if (draft.paragraph.length > 0) {
    flush(draft);
  }
  draft.list ??= { ordered, items: [] };
  draft.list.items.push([{ t: 'p', children: inlines(text) }]);
}

/** A line that is none of the other kinds: the wrapped end of the item above while a list is open, else a line of a paragraph. */
function takeText(draft: Draft, line: string): void {
  const last = draft.list?.items.at(-1)?.[0];
  if (last?.t === 'p' && INDENTED.test(line)) {
    last.children.push(...inlines(` ${line.trim()}`));
    return;
  }
  flush(draft);
  draft.paragraph.push(line.trim());
}

/** One line of the notes into the draft (a fenced block is read by {@link notesDoc}, which owns the cursor). */
function takeLine(draft: Draft, line: string): void {
  const heading = HEADING.exec(line);
  const item = BULLET.exec(line) ?? NUMBERED.exec(line);
  if (line.trim() === '') {
    flush(draft);
  } else if (heading !== null) {
    flush(draft);
    const level = HEADING_LEVELS[Math.min(HEADING_LEVELS.length, heading[1]?.length ?? 1) - 1];
    draft.blocks.push({ t: 'heading', level: level ?? 4, children: inlines(heading[2] ?? '') });
  } else if (RULE.test(line)) {
    flush(draft);
    draft.blocks.push({ t: 'rule' });
  } else if (item === null) {
    takeText(draft, line);
  } else {
    takeItem(draft, line, item[1] ?? '');
  }
}

/**
 * A release's notes (Markdown) as a document of the subset the notes use: headings, paragraphs, lists (one level; a nested bullet joins
 * its list), code, rules, and strong, emphasis, code and `https` links inside a line. It reads nothing else: raw HTML, an image or a link
 * of another scheme is plain text, and the document holds no markup, so nothing in the notes can run when it is drawn.
 */
export function notesDoc(markdown: string): Doc {
  const draft: Draft = { blocks: [], paragraph: [], list: undefined };
  const lines = markdown.replaceAll('\r\n', '\n').split('\n');
  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at] ?? '';
    if (!FENCE.test(line)) {
      takeLine(draft, line);
      continue;
    }
    flush(draft);
    const body: string[] = [];
    for (at += 1; at < lines.length && !FENCE.test(lines[at] ?? ''); at += 1) {
      body.push(lines[at] ?? '');
    }
    draft.blocks.push({ t: 'code', text: body.join('\n') });
  }
  flush(draft);
  return draft.blocks;
}
