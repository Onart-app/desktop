// The generic checkpoint graph: a loader, two text encoders, an empty latent, a sampler, the VAE and a save, in the shape of the
// `image_sdxl_simple` template. It runs any whole checkpoint the engine can load, whatever its family: the engine detects the model from
// the file's keys and widens the empty latent to its channels. A model file of the user's own that no entry of a family fits runs on it,
// with the numbers of a family it was matched to or those its header says.
import { LOCAL_MAKER, TemplateEntrySchema } from '@onart/contracts';

import { ENTRY_FILES } from './entries.ts';

import type { TemplateEntry } from '@onart/contracts';

/** The shipped entry whose graph, bindings and modes this one has: the plain checkpoint graph. */
const SHAPE_ID = 'sdxl-base';

/** The id of the generic entry: a family the catalog never lists, only a file of the user's own runs on it. */
const GENERIC_ID = 'generic-checkpoint';

/** The one role of the graph. */
const ROLE = 'checkpoint';

/** The file the placeholder variant names: a model of his own swaps its own file in. */
const PLACEHOLDER_FILE = 'checkpoint.safetensors';

/**
 * The generic checkpoint entry: the plain checkpoint graph with its modes (text to image, image to image, an edit of an area) and the
 * LoRA block that accepts a LoRA by its keys, no family named. Its one role holds a placeholder file; the model of his own that runs on it
 * replaces it.
 * @throws {Error} When the shipped entry it is shaped from is missing.
 */
function genericCheckpoint(): TemplateEntry {
  const shape = ENTRY_FILES.map((file) => TemplateEntrySchema.parse(file.entry)).find(
    (entry) => entry.manifest.id === SHAPE_ID,
  );
  const catalog = shape?.manifest.catalog;
  if (shape === undefined || catalog === undefined) {
    throw new Error(
      `the generic checkpoint graph is shaped from the entry ${SHAPE_ID}, which is not shipped`,
    );
  }
  const { manifest } = shape;
  const { loras } = manifest;
  const { roles, defaultsSource } = catalog;
  return TemplateEntrySchema.parse({
    ...shape,
    manifest: {
      ...manifest,
      id: GENERIC_ID,
      short: 'generic',
      label: 'Generic graph',
      license: { name: 'unknown', commercial: 'unknown' },
      sources: {
        [ROLE]: {
          folder: 'checkpoints',
          default: 'local',
          variants: [
            {
              id: 'local',
              label: 'Own file',
              file: PLACEHOLDER_FILE,
              bytes: 1,
              sha256: '0'.repeat(64),
              origin: 'local',
            },
          ],
        },
      },
      loras: loras === undefined ? undefined : { ...loras, hub: undefined },
      catalog: {
        source: 'local',
        maker: LOCAL_MAKER,
        description: 'The generic graph for a checkpoint',
        rank: catalog.rank,
        ...(roles === undefined ? {} : { roles }),
        defaultsSource,
      },
    },
  });
}

/** The generic checkpoint entry, parsed once when the module loads. */
export const GENERIC_CHECKPOINT: TemplateEntry = genericCheckpoint();
