import {
  drawnSize,
  EDIT_MODE,
  inputName,
  ManifestSchema,
  REMOTE_PROVIDER_FACTS,
} from '@onart/contracts';

import { IDEOGRAM_DEFAULT_QUALITY, IDEOGRAM_QUALITIES, IDEOGRAM_ROWS } from './ideogram-rows.ts';
import { dimensionsReach, profilesOf, remoteModelId, rowAdapter } from './remote-model-kit.ts';

import type { Manifest, ModelAdapter, RemoteJobPayload, ResolvedJob } from '@onart/contracts';
import type { IdeogramRow } from './ideogram-rows.ts';

/** The provider's id of Ideogram in a manifest, its `engine` and the prefix of every model's id. */
const PROVIDER = 'ideogram';

/** The name of the knob that picks the quality level, and its choices. */
const QUALITY_KNOB = 'quality';
const QUALITIES = Object.keys(IDEOGRAM_QUALITIES) as (keyof typeof IDEOGRAM_QUALITIES)[];

/** The level an edit is asked at: the one Ideogram's edit rates are stated for. */
const EDIT_QUALITY = 'high';

/** The sides a frame may have and their grid: multiples of 32, 256 to 4096 (Ideogram takes up to 8192 but not above 4096 × 4096). */
const SIDES = { min: 256, max: 4096, step: 32 } as const;

/** The pictures an edit takes besides the one it changes: Ideogram's references (three while a mask is sent), and the most with no mask. */
const EDIT_REFS = 5;

/** The modes of a row: text to image, or the edit of a picture (the first reference) and the repaint of a masked area. */
const modesOf = (row: IdeogramRow): Manifest['modes'] =>
  row.edits
    ? {
        [EDIT_MODE]: {
          label: 'Edit',
          refs: { min: 1, max: EDIT_REFS },
          size: 'firstRef' as const,
        },
        inpaint: {
          label: 'Edit an area',
          init: true,
          mask: true,
          refs: { min: 0, max: 3 },
          size: 'init' as const,
        },
      }
    : { t2i: { label: 'Text to image' } };

/** The manifest of one row; `undefined` when the studio cannot hold its names. */
const manifestOf = (row: IdeogramRow): Manifest | undefined => {
  const { min, max, multipleOf, longs } = dimensionsReach(SIDES);
  const service = REMOTE_PROVIDER_FACTS.ideogram.name;
  return ManifestSchema.safeParse({
    id: remoteModelId(PROVIDER, row.id),
    version: '1.0.0',
    label: `${row.name} (${service})`,
    engine: PROVIDER,
    license: {
      name: `${row.name} on ${service}`,
      commercial: 'unknown',
      note: `Runs on ${service}’s servers and is billed by ${service}; the model’s own licence has not been checked.`,
    },
    modes: modesOf(row),
    features: { negative: false, transparent: false, seed: true },
    limits: { minSide: min, maxSide: max, multipleOf },
    defaults: { steps: 1, cfg: 1 },
    profiles: profilesOf(longs),
    ...(row.edits
      ? {}
      : {
          knobs: {
            [QUALITY_KNOB]: {
              kind: 'choice',
              default: IDEOGRAM_DEFAULT_QUALITY,
              options: [...QUALITIES],
            },
          },
        }),
    remote: {
      provider: PROVIDER,
      endpoint: row.model,
      ...(row.price === undefined ? {} : { price: row.price }),
    },
  }).data;
};

/** The word Ideogram takes for the quality a job picked (the default level when none, or an unknown one, is picked). */
const qualityOf = (job: ResolvedJob): string => {
  const picked = job.params?.[QUALITY_KNOB];
  return typeof picked === 'string' && picked in IDEOGRAM_QUALITIES
    ? IDEOGRAM_QUALITIES[picked as keyof typeof IDEOGRAM_QUALITIES]
    : IDEOGRAM_QUALITIES[IDEOGRAM_DEFAULT_QUALITY];
};

/**
 * The input of a call: the prompt, the seed and the quality level; a text call also the size as `WIDTHxHEIGHT`, an edit its pictures by
 * name (the base of a repaint, then the references) and its mask, which the engine turns into the files of the request.
 */
const inputOf = (row: IdeogramRow, job: ResolvedJob): RemoteJobPayload['input'] => {
  if (!row.edits) {
    const { width, height } = drawnSize(job);
    return {
      prompt: job.promptResolved,
      size: `${String(width)}x${String(height)}`,
      quality: qualityOf(job),
      seed: job.seed,
    };
  }
  const pictures = [...(job.init === undefined ? [] : [job.init]), ...job.refs];
  return {
    prompt: job.promptResolved,
    quality: EDIT_QUALITY,
    seed: job.seed,
    references: pictures.map(inputName),
    ...(job.mask === undefined ? {} : { mask: inputName(job.mask) }),
  };
};

/** The adapters of Ideogram's models, one per row, in the rows' order; a row the studio cannot hold fails the start. */
export const ideogramAdapters = (): ModelAdapter[] =>
  IDEOGRAM_ROWS.map((row) => rowAdapter(PROVIDER, row, manifestOf, inputOf));
