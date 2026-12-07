import { stat } from 'node:fs/promises';

import { AppError } from '@onart/contracts';

import { loadSharp, sourceError } from './sharp-resizer.ts';

import type { ContactSheets } from '@onart/core';

/** The canvas the cells lie on, seen in the gaps: dark, so a light frame stands out. */
const CANVAS = { r: 24, g: 24, b: 24 } as const;

/**
 * core's `ContactSheets` over sharp and node:fs. `compose` fits every frame inside its cell (EXIF orientation applied,
 * never enlarged past the cell, never cropped) and centres it; the PNG comes back as bytes and nothing is written.
 */
export const makeContactSheets = (): ContactSheets => ({
  compose: async ({ sources, grid }) => {
    await Promise.all(
      sources.map((source) =>
        stat(source).catch((error: unknown) => {
          throw sourceError(source, error);
        }),
      ),
    );
    const sharp = await loadSharp();
    try {
      const cells = await Promise.all(
        sources.map(async (source, index) => {
          const { data, info } = await sharp(source)
            .autoOrient()
            .resize({ width: grid.cellWidth, height: grid.cellHeight, fit: 'inside' })
            .raw()
            .toBuffer({ resolveWithObject: true });
          const column = index % grid.columns;
          const row = Math.floor(index / grid.columns);
          return {
            input: data,
            raw: { width: info.width, height: info.height, channels: info.channels },
            left:
              column * (grid.cellWidth + grid.gap) + Math.floor((grid.cellWidth - info.width) / 2),
            top:
              row * (grid.cellHeight + grid.gap) + Math.floor((grid.cellHeight - info.height) / 2),
          };
        }),
      );
      const png = await sharp({
        create: { width: grid.width, height: grid.height, channels: 3, background: CANVAS },
      })
        .composite(cells)
        .png()
        .toBuffer();
      return { png: png.toString('base64'), width: grid.width, height: grid.height };
    } catch (error) {
      throw new AppError(
        'INTERNAL',
        `Cannot make the contact sheet: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  },
});
