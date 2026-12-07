import './node-guard.ts';

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assertMaster,
  deriveDevTile,
  deriveDevTray,
  deriveFavicon,
  deriveSidebar,
  deriveTile,
  deriveTray,
  MARK_WHITE,
  packBmp,
  packIco,
  renderMasterPaths,
  SIDEBAR_SIZE,
  TILE_COLOR,
} from './draw-icons/derive.ts';

/*
 * `node scripts/draw-icons.ts`: derives every Onart icon, and the installer's welcome band, from the master
 * `assets/onart-logo.svg` into `apps/web/public/icons/` and writes the wordmark's paths into
 * `apps/web/src/shared/ui/c-onart-mark/master-paths.ts`. The master is read, its SHA-256 checked first, never written.
 * Rasters that cannot follow the background are the white O on an opaque #0e0e0e tile; the SVG favicon and the tray
 * follow the theme. The dev copy's set (`icons/dev/`: the app icon and the tray pair) is the same tile with the O filled and the agent's
 * `>_` in it, drawn from the same checked master. Run it only when the master or the rules change, and commit the outputs (the gate runs no sharp).
 */

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const ICONS = join(ROOT, 'apps', 'web', 'public', 'icons');
/** The dev copy's set: its app icon and tray pictures, beside the stable ones. */
const DEV_ICONS = join(ICONS, 'dev');
const MASTER = join(ROOT, 'assets', 'onart-logo.svg');
const PATHS_TS = join(
  ROOT,
  'apps',
  'web',
  'src',
  'shared',
  'ui',
  'c-onart-mark',
  'master-paths.ts',
);

/** The slice of sharp this script calls (the root package does not depend on sharp, so it has no types for it). */
interface Pipeline {
  resize(width: number, height: number): Pipeline;
  flatten(options: { background: string }): Pipeline;
  removeAlpha(): Pipeline;
  raw(): Pipeline;
  png(): Pipeline;
  toBuffer(): Promise<Buffer>;
}
const sharp = createRequire(join(ROOT, 'packages', 'infra', 'package.json'))('sharp') as (
  input: Buffer,
  options: { density: number },
) => Pipeline;

const masterBytes = readFileSync(MASTER);
assertMaster(masterBytes);
const master = masterBytes.toString('utf8');

/** Rasterises an SVG of `svgSize` user units to exactly `size` px. */
async function raster(svg: string, svgSize: number, size: number): Promise<Buffer> {
  return sharp(Buffer.from(svg), { density: Math.max(72, Math.ceil((72 * size * 2) / svgSize)) })
    .resize(size, size)
    .png()
    .toBuffer();
}

async function tile(size: number, markShare: number, shape: 'squircle' | 'bleed'): Promise<Buffer> {
  return raster(deriveTile(master, { size, markShare, shape }), size, size);
}

/** Drops the alpha channel (colour type 2), as the apple-touch icon must be opaque. */
async function opaque(png: Buffer): Promise<Buffer> {
  return sharp(png, { density: 72 }).flatten({ background: TILE_COLOR }).png().toBuffer();
}

function write(name: string, data: string | Buffer, folder: string = ICONS): void {
  writeFileSync(join(folder, name), data);
  console.log(`${folder === ICONS ? '' : 'dev/'}${name}: ${String(data.length)} bytes`);
}

write('favicon.svg', deriveFavicon(master));
write('favicon-32.png', await tile(32, 0.5, 'squircle'));
write('icon-192.png', await tile(192, 0.5, 'squircle'));
write('icon-512.png', await tile(512, 0.5, 'squircle'));
write('icon-maskable-512.png', await tile(512, 0.4, 'bleed'));
// Opaque on purpose (iOS masks it itself): the corners are the tile's colour, so no alpha channel is needed.
write('apple-touch-icon.png', await opaque(await tile(180, 0.5, 'bleed')));

const icoSizes = [16, 20, 24, 32, 40, 48, 64, 256];
const icoPngs: Buffer[] = [];
for (const size of icoSizes) icoPngs.push(await tile(size, 0.5, 'squircle'));
write('app.ico', packIco(icoPngs));

const trayScales: readonly [string, number][] = [
  ['', 16],
  ['@1.5x', 24],
  ['@2x', 32],
];
for (const [theme, color] of [
  ['dark', MARK_WHITE],
  ['light', TILE_COLOR],
] as const) {
  const svg = deriveTray(master, color);
  for (const [suffix, size] of trayScales) {
    write(`tray-${theme}${suffix}.png`, await raster(svg, 36, size));
  }
}

// The dev copy's own set (the studio run from the repository): the same master and tile, the O filled with the agent's `>_` in it.
mkdirSync(DEV_ICONS, { recursive: true });
const devTile = async (size: number): Promise<Buffer> =>
  raster(deriveDevTile(master, { size, markShare: 0.5 }), size, size);
const devIcoPngs: Buffer[] = [];
for (const size of icoSizes) devIcoPngs.push(await devTile(size));
write('app.ico', packIco(devIcoPngs), DEV_ICONS);
for (const [theme, color] of [
  ['dark', MARK_WHITE],
  ['light', TILE_COLOR],
] as const) {
  const svg = deriveDevTray(master, color);
  for (const [suffix, size] of trayScales) {
    write(`tray-${theme}${suffix}.png`, await raster(svg, 36, size), DEV_ICONS);
  }
}

/** The installer's band: the derived SVG rasterised to its exact size, as three bytes a pixel, packed as a 24-bit bitmap. */
async function sidebar(): Promise<Buffer> {
  const { width, height } = SIDEBAR_SIZE;
  const pixels = await sharp(Buffer.from(deriveSidebar(master)), { density: 288 })
    .resize(width, height)
    .flatten({ background: TILE_COLOR })
    .removeAlpha()
    .raw()
    .toBuffer();
  return packBmp(pixels, width, height);
}
write('installer-sidebar.bmp', await sidebar());

writeFileSync(PATHS_TS, renderMasterPaths(master));
console.log('master-paths.ts written');
