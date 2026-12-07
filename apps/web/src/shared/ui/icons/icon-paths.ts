import { GLYPHS } from './glyphs.ts';

import type { GlyphName } from './glyphs.ts';
import type { IconEntry } from './registry.ts';

/** One SVG element of an icon's drawing: a tag and its attributes (an own node's, or a glyph's outline). */
type ShapeNode = readonly [tag: string, attributes: Readonly<Record<string, unknown>>];

/**
 * One `<path>` of the mask: the outline of every element that shares one paint (`attributes`: fill, stroke width,
 * dashes… — empty for the plain stroke the stylesheet gives every glyph).
 */
export interface MaskPath {
  /** The path data: one subpath per element (or more, for an element that is a path itself). */
  d: string;
  /** Every attribute but the geometry, as the element carried it. */
  attributes: Record<string, string | number>;
}

/** The geometry attributes of the shapes `toPathData` knows. They never reach a paint. */
const GEOMETRY = new Set([
  'd',
  'x',
  'y',
  'width',
  'height',
  'rx',
  'ry',
  'cx',
  'cy',
  'r',
  'x1',
  'y1',
  'x2',
  'y2',
  'points',
]);

/** Up to six decimals and no float noise (`0.1 + 0.2`, a third of 16 units). */
const fmt = (n: number): string => String(Number(n.toFixed(6)));

/** An attribute's value as the text it was written in; anything but a string or a number is no value. */
const text = (value: unknown): string =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';

const num = (attributes: Readonly<Record<string, unknown>>, name: string): number =>
  Number(attributes[name] ?? 0);

/** The corner radius an SVG rect resolves: a missing one takes the other, and neither passes half the side. */
function cornerRadii(attributes: Readonly<Record<string, unknown>>, w: number, h: number) {
  const rx = attributes.rx === undefined ? undefined : num(attributes, 'rx');
  const ry = attributes.ry === undefined ? undefined : num(attributes, 'ry');
  return [Math.min(rx ?? ry ?? 0, w / 2), Math.min(ry ?? rx ?? 0, h / 2)] as const;
}

/** A rect as the SVG spec draws it: from the end of the top-left corner, clockwise. */
function rectData(attributes: Readonly<Record<string, unknown>>): string {
  const [x, y, w, h] = [
    num(attributes, 'x'),
    num(attributes, 'y'),
    num(attributes, 'width'),
    num(attributes, 'height'),
  ];
  const [rx, ry] = cornerRadii(attributes, w, h);
  if (rx <= 0 || ry <= 0) return `M${fmt(x)} ${fmt(y)}H${fmt(x + w)}V${fmt(y + h)}H${fmt(x)}Z`;
  const arc = (dx: number, dy: number): string =>
    `A${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(dx)} ${fmt(dy)}`;
  return (
    `M${fmt(x + rx)} ${fmt(y)}H${fmt(x + w - rx)}${arc(x + w, y + ry)}V${fmt(y + h - ry)}${arc(x + w - rx, y + h)}` +
    `H${fmt(x + rx)}${arc(x, y + h - ry)}V${fmt(y + ry)}${arc(x + rx, y)}Z`
  );
}

/** A circle or ellipse as the SVG spec draws it: from its right-most point, clockwise, in four arcs (two would be degenerate for a dash). */
function ellipseData(cx: number, cy: number, rx: number, ry: number): string {
  if (rx <= 0 || ry <= 0) return '';
  const arc = (x: number, y: number): string => `A${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x)} ${fmt(y)}`;
  return `M${fmt(cx + rx)} ${fmt(cy)}${arc(cx, cy + ry)}${arc(cx - rx, cy)}${arc(cx, cy - ry)}${arc(cx + rx, cy)}Z`;
}

/** The coordinate pairs of a `points` list as `M…L…`; an odd trailing number is dropped, as the browser does. */
function pointsData(points: unknown, close: boolean): string {
  const values = text(points)
    .split(/[\s,]+/)
    .filter((v) => v !== '')
    .map(Number);
  const pairs: string[] = [];
  for (let i = 0; i + 1 < values.length; i += 2) {
    pairs.push(
      `${pairs.length === 0 ? 'M' : 'L'}${fmt(values[i] ?? 0)} ${fmt(values[i + 1] ?? 0)}`,
    );
  }
  return pairs.length === 0 ? '' : pairs.join('') + (close ? 'Z' : '');
}

/** The next number of a path's data, after any separator (sticky: it must start right there). */
const NUMBER = /[\s,]*([-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?)/y;

/**
 * A path's data made safe to follow another subpath. Standing alone, a leading `m` is absolute (and its further pairs are relative
 * lines); after another subpath it would be relative to where that one ended, so it is spelled `M` with the same first point.
 */
function standalone(d: string): string {
  const text = d.trim();
  if (!text.startsWith('m')) return text;
  NUMBER.lastIndex = 1;
  const x = NUMBER.exec(text)?.[1];
  const y = NUMBER.exec(text)?.[1];
  if (x === undefined || y === undefined) return text;
  const rest = text.slice(NUMBER.lastIndex).replace(/^[\s,]+/, '');
  const head = `M${x} ${y}`;
  if (rest === '') return head;
  return /^[a-zA-Z]/.test(rest) ? head + rest : `${head}l${rest}`;
}

/**
 * The path data an element draws, exactly: `path` as it is, `rect` (with its corners), `circle`, `ellipse`, `line`, `polyline` and
 * `polygon` as the SVG spec's equivalent path (same start point and direction, so a dash lands where it did). `undefined` for any other
 * tag, which the caller must then draw as it is.
 */
export function toPathData(
  tag: string,
  attributes: Readonly<Record<string, unknown>>,
): string | undefined {
  switch (tag) {
    case 'path':
      return standalone(text(attributes.d));
    case 'rect':
      return rectData(attributes);
    case 'circle':
      return ellipseData(
        num(attributes, 'cx'),
        num(attributes, 'cy'),
        num(attributes, 'r'),
        num(attributes, 'r'),
      );
    case 'ellipse':
      return ellipseData(
        num(attributes, 'cx'),
        num(attributes, 'cy'),
        num(attributes, 'rx'),
        num(attributes, 'ry'),
      );
    case 'line':
      return `M${fmt(num(attributes, 'x1'))} ${fmt(num(attributes, 'y1'))}L${fmt(num(attributes, 'x2'))} ${fmt(num(attributes, 'y2'))}`;
    case 'polyline':
      return pointsData(attributes.points, false);
    case 'polygon':
      return pointsData(attributes.points, true);
    default:
      return undefined;
  }
}

/**
 * The mask's paths of an icon's elements: every element that shares a paint becomes one subpath of one `<path>`, so a stroke or a cap
 * that overlaps another is covered once, not twice (two anti-aliased edges that each cover half a pixel make three quarters, a knot
 * brighter than the line). Elements that paint differently (a dashed frame, a filled cell, a heavier stroke) stay apart, in the order they
 * first appear; a tag that cannot be turned into a path throws, so a new icon with one is noticed by the test, not on screen.
 */
export function maskPaths(nodes: readonly ShapeNode[]): MaskPath[] {
  const groups = new Map<string, MaskPath>();
  for (const [tag, attributes] of nodes) {
    const d = toPathData(tag, attributes);
    if (d === undefined) throw new Error(`An icon element <${tag}> has no path form`);
    const paint: Record<string, string | number> = {};
    for (const name of Object.keys(attributes).sort()) {
      if (!GEOMETRY.has(name)) paint[name] = attributes[name] as string | number;
    }
    const key = JSON.stringify(paint);
    const group = groups.get(key);
    if (group) group.d += d;
    else groups.set(key, { d, attributes: paint });
  }
  return [...groups.values()];
}

/** The outline of a Material Symbol: its FILL 1 form when `filled` and it has one, else the plain one. */
const glyphData = (name: GlyphName, filled: boolean): string => {
  const [outline = '', fill] = GLYPHS[name].split('|');
  return (filled ? fill : undefined) ?? outline;
};

/** The elements a registry entry draws: a glyph is one filled path (shrunk about the grid's centre by its `scale`), an own icon its nodes. */
function entryNodes(entry: IconEntry): readonly ShapeNode[] {
  if (entry.kind !== 'glyph') return entry.nodes;
  const shape = {
    d: glyphData(entry.name, entry.filled === true),
    fill: 'currentColor',
    stroke: 'none',
  };
  return [
    [
      'path',
      entry.scale === undefined
        ? shape
        : {
            ...shape,
            transform: `translate(10 10) scale(${String(entry.scale)}) translate(-10 -10)`,
          },
    ],
  ];
}

/** Entries are immutable and few (one per icon, plus the ratio frames a model offers): the merge is done once each. */
const cache = new WeakMap<object, readonly MaskPath[]>();

/** The mask paths of a registry entry (see `maskPaths`), cached on it. */
export function iconMaskPaths(entry: IconEntry): readonly MaskPath[] {
  const cached = cache.get(entry);
  if (cached) return cached;
  const paths = maskPaths(entryNodes(entry));
  cache.set(entry, paths);
  return paths;
}
