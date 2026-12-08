/**
 * The families of the `hub-diffusion` scene with the files of the FLUX.1 dev family made small: its parts (the VAE, the two text encoders) and
 * its diffusion file keep their names, labels and URLs, and their size and hash are those of a few hundred KB of filler the model host serves
 * by the file's name, so a bare FLUX finetune of the fake Hugging Face installs with its parts by one press and every download lands whole.
 */
import { ManifestSchema, variantFileName } from '@onart/contracts';

import { filler, scaled, sha256Of } from './model-files.ts';
import { LOCAL_SEED } from './local-scene.ts';

import type { TemplateEntry } from '@onart/contracts';
import type { Blob } from './model-files.ts';

/** The family whose files the scene serves small: the one the scene's bare FLUX finetune runs on. */
const FAMILY = 'flux1-dev';

/** The small files of the family, by the file's name: what the model host serves for the family's URLs. */
const blobsOf = (entry: TemplateEntry): readonly Blob[] =>
  Object.values(entry.manifest.sources ?? {}).flatMap((role) =>
    role.variants.map((variant) => {
      const name = variantFileName(variant);
      const content = filler(name, scaled(variant.bytes));
      return { name, folder: role.folder, content, sha256: sha256Of(content) };
    }),
  );

/** The entry with every file of its roles pinned to the small file the host serves under that name. */
const smallEntry = (entry: TemplateEntry, blobs: ReadonlyMap<string, Blob>): TemplateEntry => ({
  ...entry,
  manifest: ManifestSchema.parse({
    ...entry.manifest,
    sources: Object.fromEntries(
      Object.entries(entry.manifest.sources ?? {}).map(([role, sources]) => [
        role,
        {
          ...sources,
          variants: sources.variants.map((variant) => {
            const blob = blobs.get(variantFileName(variant));
            return blob === undefined
              ? variant
              : { ...variant, bytes: blob.content.length, sha256: blob.sha256 };
          }),
        },
      ]),
    ),
  }),
});

const family = LOCAL_SEED.find((entry) => entry.manifest.id === FAMILY);

/** The small files of the FLUX.1 dev family, for the model host to serve. */
export const HUB_DIFFUSION_BLOBS: readonly Blob[] = family === undefined ? [] : blobsOf(family);

/** The scene's families: the shipped entries as the `local` scene has them, the FLUX.1 dev one over small files. */
export const HUB_DIFFUSION_SEED: readonly TemplateEntry[] = LOCAL_SEED.map((entry) =>
  entry.manifest.id === FAMILY
    ? smallEntry(entry, new Map(HUB_DIFFUSION_BLOBS.map((blob) => [blob.name, blob])))
    : entry,
);
