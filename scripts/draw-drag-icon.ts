import './node-guard.ts';

import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/*
 * `node scripts/draw-drag-icon.ts`: renders the shell's OS drag icon from its source
 * `apps/web/public/icons/drag-badge.svg` into `drag-badge@2x.png` beside it: 138 x 88 DIP drawn at 2x (276 x 176 px),
 * which Electron reads as a high-resolution image because of the `@2x` in the name. The size is not free: Electron
 * draws the image as a button with the file's path beside it and puts the pointer at the button's centre, so the
 * width and the bubble's place are what put the bubble's corner on the pointer (see the SVG's comment). Run it after editing the
 * SVG and commit both files. sharp is the server's dependency, so it is found through `packages/infra`.
 */

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const ICONS = join(ROOT, 'apps', 'web', 'public', 'icons');
const SCALE = 2;
const DIP_W = 138;
const DIP_H = 88;

/** The slice of sharp this script calls (the root package does not depend on sharp, so it has no types for it). */
interface Pipeline {
  resize(width: number, height: number): Pipeline;
  png(): Pipeline;
  toBuffer(): Promise<Buffer>;
}
const sharp = createRequire(join(ROOT, 'packages', 'infra', 'package.json'))('sharp') as (
  input: Buffer,
  options: { density: number },
) => Pipeline;

const png = await sharp(readFileSync(join(ICONS, 'drag-badge.svg')), { density: 72 * SCALE })
  .resize(DIP_W * SCALE, DIP_H * SCALE)
  .png()
  .toBuffer();
writeFileSync(join(ICONS, 'drag-badge@2x.png'), png);
console.log(
  `drag-badge@2x.png: ${String(png.length)} bytes, ${String(DIP_W * SCALE)} x ${String(DIP_H * SCALE)} px`,
);
