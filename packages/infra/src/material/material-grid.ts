// Material Symbols' drawings on the studio's grid: Google's static SVGs (the 960-unit grid) turned into the path data of the 20 px icon.
// No imports: `scripts/build-icons.ts` (the committed glyph table) and the studio's own glyph source (a glyph fetched when picked) share it.

/** Google's static host of the Material Symbols SVGs, and where the Rounded set lives on it. */
const MATERIAL_GLYPH_SOURCE =
  'https://fonts.gstatic.com/s/i/short-term/release/materialsymbolsrounded';

/** The two forms of a glyph the studio draws: the outline and the filled one (a pressed toggle), weight 500. */
export type MaterialForm = 'wght500' | 'wght500fill1';

/** The URL of one form of the glyph `name` (a Material name: lower case, digits, underscores) at the 20 px optical size. */
const materialFormUrl = (name: string, form: MaterialForm): string =>
  `${MATERIAL_GLYPH_SOURCE}/${name}/${form}/20px.svg`;

/** The source grid is 960 units wide with its origin at the bottom left (`viewBox="0 -960 960 960"`): 48 units to a pixel of the 20 px icon. */
const UNITS = 48;
const TOP = 960;

/** The number of arguments of each path command. */
const ARGS: Readonly<Record<string, number>> = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  C: 6,
  S: 4,
  Q: 4,
  T: 2,
  A: 7,
  Z: 0,
};
const NUMBER = /[\s,]*([-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?)/iy;
const FLAG = /[\s,]*([01])/y;

/** One number of the output: 2 decimals, no trailing zeros, no `-0`. */
const fmt = (n: number): string => String(Number(n.toFixed(2)) + 0);

/** A point of the 960-unit grid as `x y` on the 20-unit one (the y axis flipped to start at the top). */
const point = (x: number, y: number): string => `${fmt(x / UNITS)} ${fmt((y + TOP) / UNITS)}`;

/** The pen: where the path is, in source units. */
interface Pen {
  x: number;
  y: number;
}

/** Reads the numbers of path data in order; an arc's two flags are single characters (they may be written with no separator). */
class Reader {
  at = 0;
  readonly d: string;

  constructor(d: string) {
    this.d = d;
  }

  /** Skips separators; true while there is more to read. */
  more(): boolean {
    while (/[\s,]/.test(this.d[this.at] ?? '')) this.at += 1;
    return this.at < this.d.length;
  }

  /** The next command letter, or undefined when a number follows (the same command repeats). */
  command(): string | undefined {
    const next = this.d[this.at] ?? '';
    if (!/[a-z]/i.test(next)) return undefined;
    this.at += 1;
    return next;
  }

  number(flag = false): number {
    const re = flag ? FLAG : NUMBER;
    re.lastIndex = this.at;
    const match = re.exec(this.d);
    if (match?.[1] === undefined)
      throw new Error(`Unreadable path data near "${this.d.slice(this.at, this.at + 20)}"`);
    this.at = re.lastIndex;
    return Number(match[1]);
  }

  /** The arguments of one `upper` command. */
  args(upper: string): number[] {
    return Array.from({ length: ARGS[upper] ?? 0 }, (_, i) =>
      this.number(upper === 'A' && (i === 3 || i === 4)),
    );
  }
}

/** The arguments made absolute: a relative command's coordinates are offsets from the pen. */
function absolute(upper: string, relative: boolean, args: readonly number[], pen: Pen): number[] {
  const at = (i: number): number => (relative ? (i % 2 === 0 ? pen.x : pen.y) : 0);
  if (upper === 'H') return [(args[0] ?? 0) + (relative ? pen.x : 0)];
  if (upper === 'V') return [(args[0] ?? 0) + (relative ? pen.y : 0)];
  if (upper === 'A') return args.map((v, i) => (i >= 5 ? v + at(i - 5) : v));
  return args.map((v, i) => v + at(i));
}

/** The text of an arc's absolute arguments: two radii, the rotation, two flags and the end point. */
function arcText(abs: readonly number[]): string {
  const [rx = 0, ry = 0, rot = 0, large = 0, sweep = 0, x = 0, y = 0] = abs;
  return `${fmt(rx / UNITS)} ${fmt(ry / UNITS)} ${fmt(rot)} ${String(large)} ${String(sweep)} ${point(x, y)}`;
}

/** The text of the coordinate pairs of an absolute command. */
function pairsText(abs: readonly number[]): string {
  const pairs: string[] = [];
  for (let i = 0; i + 1 < abs.length; i += 2) pairs.push(point(abs[i] ?? 0, abs[i + 1] ?? 0));
  return pairs.join(' ');
}

/** How each command that is not a list of coordinate pairs writes its absolute arguments on the 20-unit grid. */
const WRITERS: Readonly<Record<string, (abs: readonly number[]) => string>> = {
  H: (abs) => fmt((abs[0] ?? 0) / UNITS),
  V: (abs) => fmt(((abs[0] ?? 0) + TOP) / UNITS),
  A: arcText,
};

/** Where the pen stands after an absolute command. */
function after(upper: string, abs: readonly number[], pen: Pen): Pen {
  if (upper === 'H') return { x: abs[0] ?? pen.x, y: pen.y };
  if (upper === 'V') return { x: pen.x, y: abs[0] ?? pen.y };
  return { x: abs.at(-2) ?? pen.x, y: abs.at(-1) ?? pen.y };
}

/**
 * A path's data on the 20-unit grid: every command absolute, every coordinate scaled from the 960-unit grid (the y axis flipped to
 * start at the top). The source uses relative commands and implicit repeats; both are resolved here.
 */
function toGrid(d: string): string {
  const reader = new Reader(d);
  const out: string[] = [];
  let pen: Pen = { x: 0, y: 0 };
  let start: Pen = pen;
  let command = '';
  while (reader.more()) {
    command = reader.command() ?? command;
    const upper = command.toUpperCase();
    if (ARGS[upper] === undefined) throw new Error(`Unknown path command "${command}"`);
    if (upper === 'Z') {
      out.push('Z');
      pen = start;
      continue;
    }
    const abs = absolute(upper, command !== upper, reader.args(upper), pen);
    out.push(upper + (WRITERS[upper] ?? pairsText)(abs));
    pen = after(upper, abs, pen);
    if (upper === 'M') {
      start = pen;
      // the pairs that follow a moveto are linetos
      command = command === 'm' ? 'l' : 'L';
    }
  }
  return out.join('');
}

/**
 * The outline of a glyph's SVG text on the 20-unit grid: its paths, joined. Throws when the SVG is not on the 960 grid or holds no path.
 */
function outlineOfSvg(svg: string, label: string): string {
  if (!svg.includes('viewBox="0 -960 960 960"')) throw new Error(`${label}: not on the 960 grid`);
  const paths = [...svg.matchAll(/<path\b[^>]*\bd="([^"]*)"/g)].map((m) => toGrid(m[1] ?? ''));
  if (paths.length === 0) throw new Error(`${label}: no path in the SVG`);
  return paths.join('');
}

/**
 * The outline of one form of the glyph `name` from Google: `undefined` when Google has no such glyph (404). Any other failure throws
 * (an HTTP status, a wire failure, an SVG that is not on the grid); `init` carries the caller's signal and redirect rule.
 */
export async function fetchMaterialForm(
  fetcher: typeof fetch,
  name: string,
  form: MaterialForm,
  init?: RequestInit,
): Promise<string | undefined> {
  const response = await fetcher(materialFormUrl(name, form), init);
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`${name}/${form}: HTTP ${String(response.status)}`);
  return outlineOfSvg(await response.text(), `${name}/${form}`);
}
