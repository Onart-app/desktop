/**
 * The installer's welcome and finish band, drawn at build time from the first wallpaper in the first-run window's still look: the
 * wallpaper covering the band under the shade, and the Onart O over it in white. A bitmap cannot move, so this is the window's first
 * frame: the wallpaper at the place the window's still frame stands (`coverPlace` of the cover's still layer). The numbers are the
 * stylesheet's own (`variables.sass`): the shade, the O's width as a share of the page's, and the dark look's text ink.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { WALLS } from '../../apps/web/src/shared/assets/wallpapers/walls.ts';
import { coverPlace } from '../../apps/web/src/shared/lib/motion/cover-place.ts';
import { COVER_STILL } from '../../apps/web/src/shared/lib/motion/cover-timeline.ts';
import { O_PATH } from '../../apps/web/src/shared/ui/c-onart-mark/master-paths.ts';
import { packBmp, SIDEBAR_SIZE } from '../draw-icons/derive.ts';

/** The slice of sharp the band calls (the root package does not depend on sharp, so it has no types for it). */
interface Pipeline {
  resize(options: { width: number; height: number; fit: 'cover' }): Pipeline;
  extract(region: { left: number; top: number; width: number; height: number }): Pipeline;
  removeAlpha(): Pipeline;
  ensureAlpha(): Pipeline;
  raw(): Pipeline;
  toBuffer(): Promise<Buffer>;
}
/** sharp as the build loads it. */
export type Sharp = (input: Buffer, options?: { density: number }) => Pipeline;

/** sharp, found through `packages/infra`, which depends on it. */
export const loadSharp = (repoDir: string): Sharp =>
  createRequire(join(repoDir, 'packages', 'infra', 'package.json'))('sharp') as Sharp;

/** The band's numbers, as the stylesheet states them. */
export interface BannerNumbers {
  /** The shade's alpha (black over a picture). */
  readonly shade: number;
  /** The O's width as a share of the page's: the window's mark size over its page's width. */
  readonly markShare: number;
  /** The O's colour: the dark look's text ink, 0 to 255 a channel. */
  readonly ink: readonly [number, number, number];
}

/** The O's own square, units of its path. */
const MARK_UNITS = 36;

/** One number or colour of the stylesheet's output, as text. */
const hexOrChannels = (text: string): [number, number, number] => {
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(text);
  if (hex !== null) {
    return [parseInt(hex[1] ?? '0', 16), parseInt(hex[2] ?? '0', 16), parseInt(hex[3] ?? '0', 16)];
  }
  const [r, g, b] = (text.match(/[\d.]+/g) ?? []).map(Number);
  if (r === undefined || g === undefined || b === undefined) {
    throw new Error(`the stylesheet's colour is not one this build reads: ${text}`);
  }
  return [r, g, b];
};

/** The band's numbers read from the stylesheet itself, through the web app's own sass. */
export const bannerNumbers = (repoDir: string): BannerNumbers => {
  const sass = createRequire(join(repoDir, 'apps', 'web', 'package.json'))('sass') as {
    compileString(source: string, options: { loadPaths: string[] }): { css: string };
  };
  const { css } = sass.compileString(
    `@use 'sass:map'; @use 'variables' as v; @use 'functions' as f;
     x { shade: map.get(v.$shade-alphas, shade); mark: map.get(v.$sizes-marks, onart-splash); page: map.get(v.$sizes-pages, about-w);
         ink: map.get(f.theme-colours(dark), 'text-1'); }`,
    { loadPaths: [join(repoDir, 'apps', 'web', 'src', 'app', 'styles')] },
  );
  const read = (name: string): string => {
    const found = new RegExp(`\\b${name}: ([^;]+);`).exec(css);
    if (found?.[1] === undefined) throw new Error(`the stylesheet has no number for ${name}`);
    return found[1].trim();
  };
  return {
    shade: parseFloat(read('shade')),
    markShare: parseFloat(read('mark')) / parseFloat(read('page')),
    ink: hexOrChannels(read('ink')),
  };
};

/**
 * The band's pixels, three bytes each, top row first: the wallpaper's file (`frame`, any size sharp reads) drawn as the window's first
 * frame at {@link SIDEBAR_SIZE}: covering the band under the shade, the white O in its middle.
 */
export async function drawBanner(
  sharp: Sharp,
  frame: Buffer,
  numbers: BannerNumbers,
): Promise<Uint8Array> {
  const { width, height } = SIDEBAR_SIZE;
  const mark = width * numbers.markShare;
  const place = `translate(${String((width - mark) / 2)} ${String((height - mark) / 2)}) scale(${String(mark / MARK_UNITS)})`;

  // the wallpaper covering the band, as large as the window's still frame stands on a page of this size, about the middle
  const zoom = coverPlace(COVER_STILL, SIDEBAR_SIZE).scale;
  const w = Math.ceil(width * zoom);
  const h = Math.ceil(height * zoom);
  const page = await sharp(frame)
    .resize({ width: w, height: h, fit: 'cover' })
    .extract({
      left: Math.floor((w - width) / 2),
      top: Math.floor((h - height) / 2),
      width,
      height,
    })
    .removeAlpha()
    .raw()
    .toBuffer();

  // the O's stroke: its alpha, a pixel each
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}"><path transform="${place}" fill-rule="evenodd" d="${O_PATH}"/></svg>`;
  const drawn = await sharp(Buffer.from(svg), { density: 72 }).ensureAlpha().raw().toBuffer();

  const out = new Uint8Array(width * height * 3);
  for (let at = 0; at < width * height; at++) {
    const stroke = (drawn[at * 4 + 3] ?? 0) / 255;
    for (let channel = 0; channel < 3; channel++) {
      // the page under the shade, then the white O over it
      const shaded = ((page[at * 3 + channel] ?? 0) / 255) * (1 - numbers.shade);
      const value = shaded * (1 - stroke) + ((numbers.ink[channel] ?? 255) / 255) * stroke;
      out[at * 3 + channel] = Math.round(Math.min(1, Math.max(0, value)) * 255);
    }
  }
  return out;
}

/** The file of the first wallpaper of {@link WALLS}: the one picture of reduced motion and of the band. */
export const firstWallpaperFile = (repoDir: string): string =>
  join(repoDir, 'apps', 'web', 'src', 'shared', 'assets', 'wallpapers', `${WALLS[0]}.webp`);

/** The band as the 24-bit bitmap file NSIS reads, drawn from the first wallpaper of the repo at `repoDir`. */
export async function drawSidebar(repoDir: string): Promise<Buffer> {
  const pixels = await drawBanner(
    loadSharp(repoDir),
    readFileSync(firstWallpaperFile(repoDir)),
    bannerNumbers(repoDir),
  );
  return packBmp(pixels, SIDEBAR_SIZE.width, SIDEBAR_SIZE.height);
}
