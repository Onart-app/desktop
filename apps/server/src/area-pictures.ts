import { join } from 'node:path';

import { makeAreaPictures, systemClock } from '@onart/infra';

import type { AreaPictures } from '@onart/core';
import type { StudioConfig } from './config.ts';
import type { RuntimeLayout } from './runtime-layout.ts';

/** Where a development studio keeps the pictures of the area passes, under its data folder. */
const AREA_PICTURES_FOLDER = join('debug', 'areas');

/**
 * The store of the area pictures: made only in the `dev` layout, where an agent reads what each area pass drew. An installed studio
 * has none: it asks its graphs for no pictures, saves none and refuses the door.
 */
export const openAreaPictures = (
  layout: Pick<RuntimeLayout, 'mode'>,
  config: Pick<StudioConfig, 'dataDir'>,
): AreaPictures | undefined =>
  layout.mode === 'dev'
    ? makeAreaPictures({ root: join(config.dataDir, AREA_PICTURES_FOLDER), clock: systemClock })
    : undefined;
