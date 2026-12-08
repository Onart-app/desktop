/**
 * The installer's welcome and finish band, drawn at build time from the first wallpaper in the first-run window's still look: the
 * wallpaper dimmed, blurred and shaded over the whole band, a fine grain blended into it, a soft glow round the O, and the same
 * wallpaper sharp and unshaded through the O's stroke. A bitmap cannot move, so this is the window's first frame. The numbers are the
 * soft backdrop's own (`$backdrop` of `variables.sass`), stated for the 432 px page and scaled to the band's width.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { WALLS } from '../../apps/web/src/shared/assets/wallpapers/walls.ts';
import { O_PATH } from '../../apps/web/src/shared/ui/c-onart-mark/master-paths.ts';
import { O_OUTER_PATH } from '../../apps/web/src/shared/ui/c-onart-mark/outer-path.ts';
import { packBmp, SIDEBAR_SIZE } from '../draw-icons/derive.ts';

/** The slice of sharp the band calls (the root package does not depend on sharp, so it has no types for it). */
interface Pipeline {
  resize(options: { width: number; height: number; fit: 'cover' }): Pipeline;
  extract(region: { left: number; top: number; width: number; height: number }): Pipeline;
  blur(sigma: number): Pipeline;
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

/** The soft backdrop's numbers, as the stylesheet states them. */
export interface BannerNumbers {
  readonly dim: number;
  readonly blur: number;
  readonly grainAlpha: number;
  readonly glowReach: number;
  readonly glowAlpha: number;
  /** The shade's alpha (black over a picture). */
  readonly shade: number;
}

/** The page's width the stylesheet states its radii on, px (`size(about-w)`). */
const PAGE_WIDTH = 432;
/** The O's width as a share of the band's: two thirds. */
const MARK_SHARE = 2 / 3;
/** The O's own square, units of its path. */
const MARK_UNITS = 36;
/** A wallpaper's size on the page at the first moment of its stay, and the O's picture's lens over it (as the window draws them). */
const ZOOM = 1.08;
const LENS = 1.1;
/** A gaussian's sigma as a share of the glow's reach (the soft backdrop's). */
const GLOW_SIGMA = 0.4;
/** The grain's seed, and its spread round the middle grey (the soft backdrop's stretched noise). */
const GRAIN_SEED = 3;
const GRAIN_SPREAD = 0.22;
/** What a sum of three centred uniforms and a 3 x 3 smoothing leave of a unit spread: the grain is stretched back by it. */
const GRAIN_SUM_SD = 0.5;
const GRAIN_SMOOTH_SD = 0.375;

/** The soft backdrop's numbers read from the stylesheet itself, through the web app's own sass. */
export const bannerNumbers = (repoDir: string): BannerNumbers => {
  const sass = createRequire(join(repoDir, 'apps', 'web', 'package.json'))('sass') as {
    compileString(source: string, options: { loadPaths: string[] }): { css: string };
  };
  const { css } = sass.compileString(
    `@use 'sass:map'; @use 'variables' as v;
     x { dim: map.get(v.$backdrop, dim); blur: map.get(v.$backdrop, blur); grain-alpha: map.get(v.$backdrop, grain-alpha);
         glow-reach: map.get(v.$backdrop, glow-reach); glow-alpha: map.get(v.$backdrop, glow-alpha); shade: map.get(v.$shade-alphas, shade); }`,
    { loadPaths: [join(repoDir, 'apps', 'web', 'src', 'app', 'styles')] },
  );
  const read = (name: string): number => {
    const found = new RegExp(`\\b${name}: ([\\d.]+)`).exec(css);
    if (found?.[1] === undefined) throw new Error(`the stylesheet has no number for ${name}`);
    return Number(found[1]);
  };
  return {
    dim: read('dim'),
    blur: read('blur'),
    grainAlpha: read('grain-alpha'),
    glowReach: read('glow-reach'),
    glowAlpha: read('glow-alpha'),
    shade: read('shade'),
  };
};

/** A small seeded generator, so the same band is drawn each time. */
const generator = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Grey grain round the middle grey, one value a pixel; each is smoothed with its neighbours, so a cell is about a pixel and a half. */
const grain = (width: number, height: number): Float32Array => {
  const next = generator(GRAIN_SEED);
  const white = new Float32Array(width * height);
  // the sum of three uniforms is near a gaussian
  for (let at = 0; at < white.length; at++) white[at] = next() + next() + next() - 1.5;
  const sample = (x: number, y: number): number =>
    white[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))] ?? 0;
  const gain = GRAIN_SPREAD / (GRAIN_SUM_SD * GRAIN_SMOOTH_SD);
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          sum += sample(x + dx, y + dy) * (dx === 0 ? 0.5 : 0.25) * (dy === 0 ? 0.5 : 0.25);
        }
      }
      out[y * width + x] = 0.5 + sum * gain;
    }
  }
  return out;
};

/** The W3C soft-light blend of a source grey over a base channel, both 0 to 1. */
const softLight = (base: number, source: number): number => {
  if (source <= 0.5) return base - (1 - 2 * source) * base * (1 - base);
  const lift = base <= 0.25 ? ((16 * base - 12) * base + 4) * base : Math.sqrt(base);
  return base + (2 * source - 1) * (lift - base);
};

/**
 * The band's pixels, three bytes each, top row first: the wallpaper's file (`frame`, any size sharp reads) drawn as the window's first
 * frame, at {@link SIDEBAR_SIZE}.
 */
export async function drawBanner(
  sharp: Sharp,
  frame: Buffer,
  numbers: BannerNumbers,
): Promise<Uint8Array> {
  const { width, height } = SIDEBAR_SIZE;
  const scale = width / PAGE_WIDTH;
  const mark = width * MARK_SHARE;
  const place = `translate(${String((width - mark) / 2)} ${String((height - mark) / 2)}) scale(${String(mark / MARK_UNITS)})`;

  /** The wallpaper covering the band, `zoom` times larger about its middle, blurred by `sigma` when asked, as raw channels. */
  const wallpaper = (zoom: number, sigma = 0): Promise<Buffer> => {
    const w = Math.ceil(width * zoom);
    const h = Math.ceil(height * zoom);
    const covered = sharp(frame)
      .resize({ width: w, height: h, fit: 'cover' })
      .extract({
        left: Math.floor((w - width) / 2),
        top: Math.floor((h - height) / 2),
        width,
        height,
      });
    return (sigma > 0 ? covered.blur(sigma) : covered).removeAlpha().raw().toBuffer();
  };
  /** A drawing's alpha, 0 to 1 a pixel, blurred by `sigma` when asked. */
  const alphaOf = async (body: string, sigma = 0): Promise<Float32Array> => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}">${body}</svg>`;
    const drawing = sharp(Buffer.from(svg), { density: 72 }).ensureAlpha();
    const pixels = await (sigma > 0 ? drawing.blur(sigma) : drawing).raw().toBuffer();
    const out = new Float32Array(width * height);
    for (let at = 0; at < out.length; at++) out[at] = (pixels[at * 4 + 3] ?? 0) / 255;
    return out;
  };

  const page = await wallpaper(ZOOM, numbers.blur * scale);
  const lens = await wallpaper(ZOOM * LENS);
  const ring = await alphaOf(`<path transform="${place}" fill-rule="evenodd" d="${O_PATH}"/>`);
  const outer = await alphaOf(`<path transform="${place}" d="${O_OUTER_PATH}"/>`);
  const halo = await alphaOf(
    `<path transform="${place}" d="${O_OUTER_PATH}"/>`,
    numbers.glowReach * scale * GLOW_SIGMA,
  );
  const noise = grain(width, height);

  const out = new Uint8Array(width * height * 3);
  for (let at = 0; at < width * height; at++) {
    for (let channel = 0; channel < 3; channel++) {
      // the page: dimmed, shaded, grained (soft light at the grain's opacity)
      let value = ((page[at * 3 + channel] ?? 0) / 255) * numbers.dim * (1 - numbers.shade);
      value += (softLight(value, noise[at] ?? 0.5) - value) * numbers.grainAlpha;
      // the glow: white, screen blended, outside the O alone
      const light = (halo[at] ?? 0) * (1 - (outer[at] ?? 0)) * numbers.glowAlpha;
      value = 1 - (1 - value) * (1 - light);
      // the O's stroke: the wallpaper sharp and unshaded
      const through = ring[at] ?? 0;
      value = value * (1 - through) + ((lens[at * 3 + channel] ?? 0) / 255) * through;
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
