/**
 * The height of an agent's note in the gallery's flow. The flow is virtual, so a block's height is
 * known before it is drawn: the parts below mirror `c-gallery-note`'s tokens in px (`lh(1)`, `space(1)`,
 * `lh(2)`, `space(2)`, a 48 px thumbnail) the way `index.vue` mirrors a group head's.
 */

/** The most lines a note shows before «Ще». */
export const NOTE_MAX_LINES = 6;

/** The meta line (the terminal icon, «Claude · 14:32») and the gap under it. */
const NOTE_META = 16;
const NOTE_META_GAP = 4;
/** One line of the note's text. */
const NOTE_LINE = 20;
/** The «Ще» line under a clamped text, and the gap above it. */
const NOTE_MORE = 20;
const NOTE_MORE_GAP = 4;
/** A thumbnail's side, the gap between thumbnails and rows, and the gap above the first row. */
const NOTE_THUMB = 48;
const NOTE_THUMB_GAP = 8;
const NOTE_THUMBS_ABOVE = 8;
/** The note's side padding (twice), as a group head's. */
const NOTE_SIDES = 4;
/** The hairline that divides a note from the tiles above it, and the gap below it (as `space(3)`). */
const NOTE_RULE = 1;
const NOTE_RULE_GAP = 12;
/** The average width of one character of the note's type, in px; a little over the real one, used where text cannot be measured. */
const CHAR_WIDTH = 8;
/** The note's text: 14 px regular, as `+text(body)`. */
const NOTE_FONT_SIZE = '14px';
const NOTE_FONT_WEIGHT = '400';
const CACHE_LIMIT = 500;

let measurer: ((text: string) => number) | null | undefined;
const linesCache = new Map<string, number>();

/** A function that measures a string in the note's type, or null where there is no canvas (tests, old engines). */
function textMeasurer(): ((text: string) => number) | null {
  if (measurer !== undefined) {
    return measurer;
  }
  measurer = null;
  if (typeof OffscreenCanvas !== 'undefined' && typeof document !== 'undefined') {
    const context = new OffscreenCanvas(1, 1).getContext('2d');
    if (context !== null) {
      const family = getComputedStyle(document.body).fontFamily;
      context.font = `${NOTE_FONT_WEIGHT} ${NOTE_FONT_SIZE} ${family}`;
      measurer = (text) => context.measureText(text).width;
    }
  }
  return measurer;
}

/** The lines one paragraph takes in `room` px: words fill a line greedily, a word wider than a line breaks anywhere. */
function paragraphLines(
  paragraph: string,
  room: number,
  measure: (text: string) => number,
): number {
  const words = paragraph.split(/\s+/).filter((word) => word !== '');
  const space = measure(' ');
  let lines = 1;
  let used = 0;
  for (const word of words) {
    let size = measure(word);
    if (used > 0 && used + space + size <= room) {
      used += space + size;
      continue;
    }
    if (used > 0) {
      lines += 1;
    }
    while (size > room) {
      // the word is wider than a line: it breaks anywhere (overflow-wrap: anywhere), so count its full lines
      lines += Math.floor(size / room);
      size %= room;
    }
    used = size;
  }
  return lines;
}

/** The estimate for where text cannot be measured: leans towards more lines (extra room under a note costs less than a cut-off line). */
function estimatedLines(message: string, width: number): number {
  const perLine = Math.max(1, Math.floor((width - NOTE_SIDES) / CHAR_WIDTH));
  return message
    .split('\n')
    .reduce((sum, line) => sum + Math.max(1, Math.ceil((line.length * 1.08) / perLine)), 0);
}

/**
 * How many lines `message` needs in a note `width` px wide: every line break starts a line, and a long line
 * wraps as the browser wraps it, measured with the canvas in the note's own type (cached per width and text,
 * once the fonts have loaded); an estimate where there is no canvas.
 */
export function noteLines(message: string, width: number): number {
  const measure = textMeasurer();
  if (measure === null) {
    return estimatedLines(message, width);
  }
  const key = `${String(width)}|${message}`;
  const known = linesCache.get(key);
  if (known !== undefined) {
    return known;
  }
  const room = Math.max(1, width - NOTE_SIDES);
  const lines = message
    .split('\n')
    .reduce((sum, paragraph) => sum + paragraphLines(paragraph, room, measure), 0);
  if (document.fonts.status === 'loaded') {
    if (linesCache.size >= CACHE_LIMIT) {
      linesCache.clear();
    }
    linesCache.set(key, lines);
  }
  return lines;
}

/** How many thumbnails fit in one row of a note `width` px wide (at least one). */
export function thumbsPerRow(width: number): number {
  return Math.max(
    1,
    Math.floor((width - NOTE_SIDES + NOTE_THUMB_GAP) / (NOTE_THUMB + NOTE_THUMB_GAP)),
  );
}

/** What a note's height is made of. */
export interface NoteShape {
  message: string;
  /** How many frames it names (a thumbnail each). */
  frames: number;
  /** The note stands under tiles, so it starts with a hairline and the gap under it. */
  ruled?: boolean;
}

/** Whether the note's text is longer than the lines it shows at first, so it offers «Ще». */
export function isClamped(message: string, width: number): boolean {
  return noteLines(message, width) > NOTE_MAX_LINES;
}

/**
 * The height of a note `width` px wide: the meta line, the text (six lines, or all of them once opened with
 * «Ще»), that «Ще» line when the text is clamped, and the rows of thumbnails of the frames it names.
 */
export function noteHeight(shape: NoteShape, width: number, expanded: boolean): number {
  const lines = noteLines(shape.message, width);
  const clamped = lines > NOTE_MAX_LINES;
  const shown = expanded ? lines : Math.min(lines, NOTE_MAX_LINES);
  const rows = Math.ceil(shape.frames / thumbsPerRow(width));
  return (
    (shape.ruled === true ? NOTE_RULE + NOTE_RULE_GAP : 0) +
    NOTE_META +
    NOTE_META_GAP +
    shown * NOTE_LINE +
    (clamped ? NOTE_MORE_GAP + NOTE_MORE : 0) +
    (rows > 0 ? NOTE_THUMBS_ABOVE + rows * NOTE_THUMB + (rows - 1) * NOTE_THUMB_GAP : 0)
  );
}
