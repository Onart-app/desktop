import {
  drawnSize,
  EDIT_MODE,
  inputName,
  ManifestSchema,
  REMOTE_PROVIDER_FACTS,
} from '@onart/contracts';

import { BFL_ROWS } from './bfl-rows.ts';
import { dimensionsReach, profilesOf, remoteModelId, rowAdapter } from './remote-model-kit.ts';

import type { Manifest, ModelAdapter, RemoteJobPayload, ResolvedJob } from '@onart/contracts';
import type { BflRow } from './bfl-rows.ts';

/** The provider's id of Black Forest Labs in a manifest, its `engine` and the prefix of every model's id. */
const PROVIDER = 'bfl';

/** The name of the knob that picks `fast` or `quality` (FLUX 3.1's `mode`), and the choices. */
const MODE_KNOB = 'mode';
const MODES = ['fast', 'quality'] as const;

/** The modes of a row: text to image, the edit with the references the model takes, and the repaint of a masked area. */
const modesOf = (row: BflRow): Manifest['modes'] => ({
  t2i: { label: 'Text to image' },
  ...(row.edit === undefined
    ? {}
    : {
        [EDIT_MODE]: { label: 'Edit', refs: { min: 1, max: row.edit }, size: 'firstRef' as const },
      }),
  ...(row.mask === true
    ? { inpaint: { label: 'Edit an area', init: true, mask: true, size: 'init' as const } }
    : {}),
});

/** The manifest of one row: a remote model that draws from a text and, where the row says so, edits; `undefined` when the studio cannot hold its names. */
const manifestOf = (row: BflRow): Manifest | undefined => {
  const { min, max, multipleOf, longs } = dimensionsReach(row.size);
  const service = REMOTE_PROVIDER_FACTS.bfl.name;
  return ManifestSchema.safeParse({
    id: remoteModelId(PROVIDER, row.model),
    version: '1.0.0',
    label: `${row.name} (${service})`,
    engine: PROVIDER,
    license: {
      name: `${row.name} on ${service}`,
      commercial: 'unknown',
      note: `Runs on ${service}’s servers and is billed by ${service}; the model’s own licence has not been checked.`,
    },
    modes: modesOf(row),
    features: { negative: false, transparent: false, seed: row.seed === true },
    limits: { minSide: min, maxSide: max, multipleOf },
    defaults: { steps: 1, cfg: 1 },
    profiles: profilesOf(longs),
    ...(row.mode === true
      ? { knobs: { [MODE_KNOB]: { kind: 'choice', default: MODES[0], options: [...MODES] } } }
      : {}),
    remote: {
      provider: PROVIDER,
      endpoint: row.model,
      ...(row.price === undefined ? {} : { price: row.price }),
    },
  }).data;
};

/** The greatest common divisor of two whole numbers. */
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** The frame's ratio as `W:H` in lowest terms, held within the 21:9 to 9:21 a ratio-only model takes. */
const ratioOf = ({ width, height }: { width: number; height: number }): string => {
  if (width * 9 > height * 21) {
    return '21:9';
  }
  if (height * 9 > width * 21) {
    return '9:21';
  }
  const divisor = gcd(width, height);
  return `${String(width / divisor)}:${String(height / divisor)}`;
};

/**
 * The pictures of a call by name: the base of a repaint, then the references, with the field they ride in, and the mask; the engine
 * turns them into what the endpoint reads. A model with no edit sends none.
 */
const picturesOf = (row: BflRow, job: ResolvedJob): RemoteJobPayload['input'] => {
  const pictures = [...(job.init === undefined ? [] : [job.init]), ...job.refs];
  return {
    ...(pictures.length === 0 || row.edit === undefined
      ? {}
      : {
          references: pictures.map(inputName),
          referenceField: row.referenceField ?? 'images',
        }),
    ...(job.mask === undefined || row.mask !== true ? {} : { mask: inputName(job.mask) }),
  };
};

/**
 * The input of a call (`POST /v1/<model>`): the prompt, the size as the endpoint takes it (a width and a height, or a ratio), the seed and
 * the PNG output where the endpoint has them, the `mode` knob, and the pictures ({@link picturesOf}).
 */
const inputOf = (row: BflRow, job: ResolvedJob): RemoteJobPayload['input'] => {
  const frame = drawnSize(job);
  const picked = job.params?.[MODE_KNOB];
  return {
    prompt: job.promptResolved,
    ...(row.size.kind === 'ratio'
      ? { aspect_ratio: ratioOf(frame) }
      : { width: frame.width, height: frame.height }),
    ...(row.seed === true ? { seed: job.seed } : {}),
    ...(row.png === true ? { output_format: 'png' } : {}),
    ...(row.mode === true ? { [MODE_KNOB]: typeof picked === 'string' ? picked : MODES[0] } : {}),
    ...picturesOf(row, job),
  };
};

/** The adapters of Black Forest Labs' models, one per row, in the rows' order; a row the studio cannot hold fails the start. */
export const bflAdapters = (): ModelAdapter[] =>
  BFL_ROWS.map((row) => rowAdapter(PROVIDER, row, manifestOf, inputOf));
