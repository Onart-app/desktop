import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { makePreviewEncodes } from '@onart/core';

import type { StudioConfig } from './config.ts';
import type { PreviewEncodes } from '@onart/core';
import type { Logger } from 'pino';

/** The preview cache as the use cases share it: its folder and the encodes running into it. */
export interface PreviewCache {
  /** `<data>\cache\thumbs`: where `getPreview` writes and `frames.purge` deletes. */
  readonly thumbsDir: string;
  /** The encodes in progress; a purge waits for a frame's own before it removes its previews. */
  readonly encodes: PreviewEncodes;
}

/**
 * Removes `<data>\cache\sheets`, where earlier versions kept contact sheets (the studio keeps none now: the caller gets the
 * picture). Every file there was the studio's own, so the folder goes whole; a leftover that Defender holds is logged and
 * the next start tries again.
 */
const removeOldSheetCache = (config: Pick<StudioConfig, 'dataDir'>, log: Logger): void => {
  try {
    rmSync(join(config.dataDir, 'cache', 'sheets'), {
      recursive: true,
      force: true,
      maxRetries: 3,
    });
  } catch (error) {
    log
      .child({ module: 'cache' })
      .warn({ err: error }, 'cannot remove the old contact sheet cache');
  }
};

/**
 * The one preview cache of a studio: wired once at start, handed to both `getPreview` and the frame actions. The start also
 * removes the old sheet cache folder, once.
 */
export const makePreviewCache = (
  config: Pick<StudioConfig, 'dataDir'>,
  log: Logger,
): PreviewCache => {
  removeOldSheetCache(config, log);
  return { thumbsDir: join(config.dataDir, 'cache', 'thumbs'), encodes: makePreviewEncodes() };
};
