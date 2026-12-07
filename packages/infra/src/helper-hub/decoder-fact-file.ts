import { readFile } from 'node:fs/promises';

import { PreviewDecoderNameSchema } from '@onart/contracts';
import { z } from 'zod';

import { writeAtomic } from '../files/atomic-file.ts';

import type { DecoderFactStore } from '@onart/core';

const FileSchema = z.object({
  version: z.literal(1),
  facts: z.array(
    z.object({
      file: z.string().min(1),
      decoder: PreviewDecoderNameSchema.nullable(),
      rgb: z.boolean(),
      factor: z.int().positive(),
    }),
  ),
});

/**
 * core's `DecoderFactStore` over one small JSON file (`<data>/cache/decoder-facts.json`): what the engine reported of held models'
 * latents. Disposable like the other caches: a missing, broken or out-of-shape file reads as no facts, and every write goes through
 * `.part` and a rename.
 */
export function makeDecoderFactFile(file: string): DecoderFactStore {
  return {
    load: async () => {
      try {
        const parsed = FileSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
        return parsed.success ? parsed.data.facts : [];
      } catch {
        return []; // no file yet, or one we cannot read: the engine tells again at the next load
      }
    },
    save: (facts) => writeAtomic(file, JSON.stringify({ version: 1, facts })),
  };
}
