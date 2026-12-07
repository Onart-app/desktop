import { copyFile, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { AreaPictureSchema, DetailBoxSchema, JobIdSchema } from '@onart/contracts';
import { AREA_PICTURES_DAYS } from '@onart/core';
import { z } from 'zod';

import { writeAtomic } from './atomic-file.ts';

import type { AreaPictures, Clock } from '@onart/core';
import type { AreaPicture } from '@onart/contracts';

/** The file of a kept frame's folder that lists its pictures. */
const INDEX_FILE = 'index.json';
const DAY_MS = 86_400_000;

/** What `index.json` holds: the job, when it was kept and each picture's file, place and box, in order. */
const IndexSchema = z.object({
  jobId: JobIdSchema,
  keptAt: z.iso.datetime(),
  pictures: z.array(
    AreaPictureSchema.omit({ node: true }).extend({
      file: z.string().min(1),
      box: DetailBoxSchema.omit({ prompt: true }).optional(),
    }),
  ),
});
type Index = z.infer<typeof IndexSchema>;

/** The file a picture is kept as: `<pass>-<role>.png`, a detail area's `detail-<n>-<role>.png`. */
const fileOf = ({ pass, area, role }: Pick<AreaPicture, 'pass' | 'area' | 'role'>): string =>
  area === undefined ? `${pass}-${role}.png` : `${pass}-${String(area)}-${role}.png`;

/** The folder's index, or `undefined` when it has none or it does not read. */
const readIndex = async (folder: string): Promise<Index | undefined> => {
  const text = await readFile(join(folder, INDEX_FILE), 'utf8').catch(() => undefined);
  if (text === undefined) {
    return undefined;
  }
  try {
    const parsed = IndexSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined; // a torn file reads as no index: the sweep ages the folder by its own time instead
  }
};

/** When a folder was kept: its index's time, else its own modification time (a keep that died before its index). */
const keptAtOf = async (folder: string): Promise<number> => {
  const index = await readIndex(folder);
  return index === undefined ? (await stat(folder)).mtimeMs : Date.parse(index.keptAt);
};

/**
 * core's `AreaPictures` over the folder `root` (`<data>\debug\areas`): a folder a frame id with its PNGs and an `index.json`, written
 * last and atomically. A folder whose index is older than {@link AREA_PICTURES_DAYS} days by `clock` is removed when the store is
 * made (the first keep or list waits for it) and at each keep; nothing outside `root` is touched, and only its sub-folders.
 */
export const makeAreaPictures = (options: {
  readonly root: string;
  readonly clock: Clock;
}): AreaPictures => {
  const { root, clock } = options;
  const sweep = async (): Promise<void> => {
    const entries = await readdir(root, { withFileTypes: true }).catch(() => []); // not made yet: nothing is kept
    const limit = clock.now().getTime() - AREA_PICTURES_DAYS * DAY_MS;
    for (const entry of entries.filter((one) => one.isDirectory())) {
      const folder = join(root, entry.name);
      const kept = await keptAtOf(folder).catch(() => undefined);
      if (kept !== undefined && kept < limit) {
        await rm(folder, { recursive: true, force: true }).catch(() => undefined); // our own folder; one that stays is swept next time
      }
    }
  };
  const first = sweep(); // none of its steps rejects: each failure is left for the next sweep
  return {
    keep: async (frameId, jobId, pictures) => {
      await first;
      const folder = join(root, frameId);
      await rm(folder, { recursive: true, force: true });
      await mkdir(folder, { recursive: true });
      for (const picture of pictures) {
        await copyFile(picture.from, join(folder, fileOf(picture)));
      }
      const index: Index = {
        jobId,
        keptAt: clock.now().toISOString(),
        pictures: pictures.map(({ pass, area, role, box }) => ({
          pass,
          area,
          role,
          box,
          file: fileOf({ pass, area, role }),
        })),
      };
      await writeAtomic(join(folder, INDEX_FILE), JSON.stringify(index));
      await sweep();
    },
    list: async (frameId) => {
      await first;
      const folder = join(root, frameId);
      const index = await readIndex(folder);
      if (index === undefined) {
        return { pictures: [] };
      }
      return {
        jobId: index.jobId,
        pictures: index.pictures.map(({ file, ...picture }) => ({
          ...picture,
          path: join(folder, file),
        })),
      };
    },
  };
};
