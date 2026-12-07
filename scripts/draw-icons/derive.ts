import { createHash } from 'node:crypto';

import {
  AGENT_CHEVRON,
  AGENT_CURSOR,
} from '../../apps/web/src/shared/ui/c-onart-mark/agent-paths.ts';

/*
 * Pure derivations of the Onart icons from the master `assets/onart-logo.svg`.
 * The master is never redrawn or reformatted: every function here takes its bytes and cuts path elements out of them
 * verbatim. No sharp, no files, so the tests pin everything without a rasteriser.
 */

/** SHA-256 of the master file. A different hash means the master changed: re-derive and review, do not "fix" it. */
export const MASTER_SHA256 = 'c7b8c6944a894dcbdbc3fc0236714489650dd345dd0b7ce5d4a57730f6c32ead';

/** The window's ground, the tile and the dark O (the gallery surface of the SPA). */
export const TILE_COLOR = '#0e0e0e';

/** The master's white. */
export const MARK_WHITE = '#ffffff';

/** Throws unless `master` hashes to {@link MASTER_SHA256}. */
export function assertMaster(master: Uint8Array): void {
  const hash = createHash('sha256').update(master).digest('hex');
  if (hash !== MASTER_SHA256) {
    throw new Error(`the master logo changed: SHA-256 ${hash}, expected ${MASTER_SHA256}`);
  }
}

/** The master's `<path .../>` elements, verbatim and in file order (four letters, then the O). */
function masterPathElements(master: string): string[] {
  return master.match(/<path\b[^>]*\/>/g) ?? [];
}

/** The `d` strings of the master's paths, verbatim, in file order (the O is last). */
export function masterPathData(master: string): string[] {
  return masterPathElements(master).map((element) => {
    const match = /\sd="([^"]*)"/.exec(element);
    if (match?.[1] === undefined) throw new Error(`a master path has no d: ${element}`);
    return match[1];
  });
}

/** The O's `<path>` element, verbatim: the master's last path. */
export function oElement(master: string): string {
  const element = masterPathElements(master).at(-1);
  if (element === undefined) throw new Error('the master has no paths');
  return element;
}

/** The squircle outline of the O (its first sub-path, the outer edge), as a `d` string. */
export function squircleData(master: string): string {
  const d = masterPathData(master).at(-1) ?? '';
  const end = d.indexOf('Z');
  if (end < 0) throw new Error('the O has no closed outer sub-path');
  return d.slice(0, end + 1);
}

const NS = 'xmlns="http://www.w3.org/2000/svg"';

/** The O alone, `viewBox 0 0 36 36`, the path as the master has it (white). */
export function deriveO(master: string): string {
  return `<svg ${NS} viewBox="0 0 36 36">\n${oElement(master)}\n</svg>\n`;
}

/**
 * The browser-tab favicon: the O, white on a dark tab strip and {@link TILE_COLOR} under `prefers-color-scheme: light`
 * (a `<style>` outranks the path's `fill` attribute, whose bytes stay).
 */
export function deriveFavicon(master: string): string {
  const style = `<style>@media (prefers-color-scheme: light){path{fill:${TILE_COLOR}}}</style>`;
  return `<svg ${NS} viewBox="0 0 36 36">\n${style}\n${oElement(master)}\n</svg>\n`;
}

/** The O in a single colour on transparent, for the tray (white for a dark taskbar, dark for a light one). */
export function deriveTray(master: string, color: string): string {
  return `<svg ${NS} viewBox="0 0 36 36">\n<style>path{fill:${color}}</style>\n${oElement(master)}\n</svg>\n`;
}

/** The look of a tile icon. */
export interface TileOptions {
  /** Side of the square canvas in px. */
  size: number;
  /** Share of the canvas the O's width takes (0.5 = today's rule; 0.4 for maskable). */
  markShare: number;
  /** `squircle`: the UI's squircle on transparent corners; `bleed`: the whole canvas is the tile. */
  shape: 'squircle' | 'bleed';
}

/** The O on an opaque {@link TILE_COLOR} tile, as an SVG of `size` x `size` user units (the rasteriser scales it). */
export function deriveTile(master: string, options: TileOptions): string {
  const { size, markShare, shape } = options;
  const scale = (size * markShare) / 36;
  const offset = (size - 36 * scale) / 2;
  const tile =
    shape === 'bleed'
      ? `<rect width="${String(size)}" height="${String(size)}" fill="${TILE_COLOR}"/>`
      : `<path transform="scale(${String(size / 36)})" d="${squircleData(master)}" fill="${TILE_COLOR}"/>`;
  const mark = `<g transform="translate(${String(offset)} ${String(offset)}) scale(${String(scale)})">${oElement(master)}</g>`;
  return `<svg ${NS} viewBox="0 0 ${String(size)} ${String(size)}" width="${String(size)}" height="${String(size)}">\n${tile}\n${mark}\n</svg>\n`;
}

/** How much the dev copy's `>_` is scaled about the O's centre, and its stroke before that scale. */
const DEV_GLYPH = { scale: 1.35, stroke: 3 } as const;

/** The agent's `>_` as the dev icon draws it: the top bar's chevron and cursor, round caps, in `color`. */
function devGlyph(color: string): string {
  const { scale, stroke } = DEV_GLYPH;
  return `<g transform="translate(18 18) scale(${String(scale)}) translate(-18 -18)" fill="none" stroke="${color}" stroke-width="${String(stroke)}" stroke-linecap="round" stroke-linejoin="round"><path d="${AGENT_CHEVRON}"/><path d="${AGENT_CURSOR}"/></g>`;
}

/**
 * The dev copy's tile: the stable tile's ground and size rule, the O filled white (its outer outline, no counter) and the agent's
 * `>_` in the ground's colour inside it. An SVG of `size` x `size` user units.
 */
export function deriveDevTile(
  master: string,
  options: Pick<TileOptions, 'size' | 'markShare'>,
): string {
  const { size, markShare } = options;
  const scale = (size * markShare) / 36;
  const offset = (size - 36 * scale) / 2;
  const tile = `<path transform="scale(${String(size / 36)})" d="${squircleData(master)}" fill="${TILE_COLOR}"/>`;
  const mark = `<g transform="translate(${String(offset)} ${String(offset)}) scale(${String(scale)})"><path fill="${MARK_WHITE}" d="${squircleData(master)}"/>${devGlyph(TILE_COLOR)}</g>`;
  return `<svg ${NS} viewBox="0 0 ${String(size)} ${String(size)}" width="${String(size)}" height="${String(size)}">\n${tile}\n${mark}\n</svg>\n`;
}

/**
 * The dev copy's tray mark: the O filled in `color` with the `>_` cut out of it (transparent, so it reads on a dark and on a light
 * taskbar alike), `viewBox 0 0 36 36`.
 */
export function deriveDevTray(master: string, color: string): string {
  const cut = `<mask id="glyph" maskUnits="userSpaceOnUse" x="0" y="0" width="36" height="36"><rect width="36" height="36" fill="#fff"/>${devGlyph('#000')}</mask>`;
  return `<svg ${NS} viewBox="0 0 36 36">\n<defs>${cut}</defs>\n<path mask="url(#glyph)" fill="${color}" d="${squircleData(master)}"/>\n</svg>\n`;
}

/** The band NSIS shows on the welcome and finish pages: width and height in px (the stock bitmap's size). */
export const SIDEBAR_SIZE = { width: 164, height: 314 } as const;

/** Length of the wordmark along the band's height, in px. */
const SIDEBAR_MARK_LENGTH = 240;

/**
 * The installer's band as an SVG of {@link SIDEBAR_SIZE} user units: the whole white wordmark, the master's five paths verbatim,
 * turned 90 degrees counter-clockwise (read from bottom to top: the O at the bottom, "nart" above), {@link SIDEBAR_MARK_LENGTH} px
 * long, centred both ways on {@link TILE_COLOR}.
 */
export function deriveSidebar(master: string): string {
  const { width, height } = SIDEBAR_SIZE;
  const scale = SIDEBAR_MARK_LENGTH / 112;
  const x = (width - 36 * scale) / 2;
  const y = (height + SIDEBAR_MARK_LENGTH) / 2;
  const mark = `<g transform="translate(${String(x)} ${String(y)}) scale(${String(scale)}) rotate(-90)">\n${masterPathElements(master).join('\n')}\n</g>`;
  return `<svg ${NS} viewBox="0 0 ${String(width)} ${String(height)}" width="${String(width)}" height="${String(height)}">\n<rect width="${String(width)}" height="${String(height)}" fill="${TILE_COLOR}"/>\n${mark}\n</svg>\n`;
}

/**
 * A 24-bit bitmap file (bottom-up, BGR, rows padded to four bytes) from `rgb`, `width` x `height` pixels of three bytes each,
 * top row first: the format NSIS reads its welcome band in.
 */
export function packBmp(rgb: Uint8Array, width: number, height: number): Buffer {
  if (rgb.length !== width * height * 3) throw new Error('the pixels do not fill the bitmap');
  const stride = Math.ceil((width * 3) / 4) * 4;
  const head = Buffer.alloc(54);
  head.write('BM', 0, 'latin1');
  head.writeUInt32LE(54 + stride * height, 2);
  head.writeUInt32LE(54, 10);
  head.writeUInt32LE(40, 14);
  head.writeInt32LE(width, 18);
  head.writeInt32LE(height, 22);
  head.writeUInt16LE(1, 26);
  head.writeUInt16LE(24, 28);
  head.writeUInt32LE(stride * height, 34);
  head.writeInt32LE(2835, 38);
  head.writeInt32LE(2835, 42);
  const body = Buffer.alloc(stride * height);
  for (let row = 0; row < height; row++) {
    const out = (height - 1 - row) * stride;
    for (let col = 0; col < width; col++) {
      const at = (row * width + col) * 3;
      body[out + col * 3] = rgb[at + 2] ?? 0;
      body[out + col * 3 + 1] = rgb[at + 1] ?? 0;
      body[out + col * 3 + 2] = rgb[at] ?? 0;
    }
  }
  return Buffer.concat([head, body]);
}

/**
 * Packs PNG images into one `.ico` (PNG-compressed entries, valid since Windows Vista). Each entry's size is read from
 * its PNG header; 256 is stored as 0. Entries keep the order given.
 */
export function packIco(pngs: readonly Uint8Array[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach((png, i) => {
    const view = Buffer.from(png.buffer, png.byteOffset, png.byteLength);
    const width = view.readUInt32BE(16);
    const height = view.readUInt32BE(20);
    const at = i * 16;
    dir.writeUInt8(width >= 256 ? 0 : width, at);
    dir.writeUInt8(height >= 256 ? 0 : height, at + 1);
    dir.writeUInt8(0, at + 2);
    dir.writeUInt8(0, at + 3);
    dir.writeUInt16LE(1, at + 4);
    dir.writeUInt16LE(32, at + 6);
    dir.writeUInt32LE(png.byteLength, at + 8);
    dir.writeUInt32LE(offset, at + 12);
    offset += png.byteLength;
  });
  return Buffer.concat([header, dir, ...pngs]);
}

/** The text of `master-paths.ts`: the five `d` strings verbatim (the O last). */
export function renderMasterPaths(master: string): string {
  const paths = masterPathData(master);
  const body = paths.map((d) => `  '${d}',`).join('\n');
  return `/*
 * GENERATED by \`node scripts/draw-icons.ts\` from assets/onart-logo.svg: do not edit by hand
 * The master's five path \`d\` strings, verbatim; the O is last.
 */

/** The master's \`viewBox\` (the whole wordmark). */
export const MASTER_VIEW_BOX = '0 0 112 36';

/** The O's \`viewBox\` (the O alone, x 0-36). */
export const O_VIEW_BOX = '0 0 36 36';

/** The master's path data: the letters n, a, r, t, then the O (an even-odd path). */
export const MASTER_PATHS: readonly string[] = [
${body}
];

/** The O's path data (the last of {@link MASTER_PATHS}); it needs \`fill-rule="evenodd"\`. */
export const O_PATH: string = MASTER_PATHS[MASTER_PATHS.length - 1] ?? '';
`;
}
