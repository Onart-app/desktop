import {
  drawnSize,
  EDIT_MODE,
  inputName,
  ManifestSchema,
  REMOTE_PROVIDER_FACTS,
} from '@onart/contracts';

import { GEMINI_ROWS, GEMINI_TIERS, priceOfTiers } from './gemini-rows.ts';
import {
  dimensionsReach,
  nearestRatio,
  profilesOf,
  remoteModelId,
  rowAdapter,
} from './remote-model-kit.ts';

import type { Manifest, ModelAdapter, RemoteJobPayload, ResolvedJob } from '@onart/contracts';
import type { GeminiRow, GeminiTier } from './gemini-rows.ts';

/** The provider's id of Google Gemini in a manifest, its `engine` and the prefix of every model's id. */
const PROVIDER = 'gemini';

/** The smallest side of a frame the studio asks of Google (the service draws its own sizes: a frame is a ratio and a tier). */
const MIN_SIDE = 256;
/** The grid the studio lays a frame's sides on. */
const STEP = 16;

/** The aspect ratios Google's `imageConfig` takes. */
const ASPECT_RATIOS = [
  '1:1',
  '1:4',
  '4:1',
  '1:8',
  '8:1',
  '2:3',
  '3:2',
  '3:4',
  '4:3',
  '4:5',
  '5:4',
  '9:16',
  '16:9',
  '21:9',
] as const;

/** The ratio Google takes nearest to the frame's own. */
const aspectRatioOf = (frame: { width: number; height: number }): string =>
  nearestRatio(ASPECT_RATIOS, frame) ?? '1:1';

/** The smallest tier of the row that covers the frame's long side, else the row's largest. */
const tierOf = (row: GeminiRow, frame: { width: number; height: number }): GeminiTier => {
  const long = Math.max(frame.width, frame.height);
  const tiers = row.tiers.map(([tier]) => tier);
  return tiers.find((tier) => GEMINI_TIERS[tier] >= long) ?? tiers.at(-1) ?? '1K';
};

/** The manifest of one row: a remote model that draws from a text and edits with up to the row's references; `undefined` when the studio cannot hold its names. */
const manifestOf = (row: GeminiRow): Manifest | undefined => {
  const largest = row.tiers.at(-1)?.[0] ?? '1K';
  const { min, max, multipleOf, longs } = dimensionsReach({
    min: MIN_SIDE,
    max: GEMINI_TIERS[largest],
    step: STEP,
  });
  const service = REMOTE_PROVIDER_FACTS.gemini.name;
  const price = priceOfTiers(row.tiers);
  return ManifestSchema.safeParse({
    id: remoteModelId(PROVIDER, row.model),
    version: '1.0.0',
    label: `${row.name} (${service})`,
    engine: PROVIDER,
    license: {
      name: `${row.name} on ${service}`,
      commercial: 'unknown',
      note: `Runs on ${service}’s servers and is billed by ${service}; the model’s own licence has not been checked.${row.note === undefined ? '' : ` ${row.note}`}`,
    },
    modes: {
      t2i: { label: 'Text to image' },
      [EDIT_MODE]: { label: 'Edit', refs: { min: 1, max: row.edit } },
    },
    features: { negative: false, transparent: false, seed: true },
    limits: { minSide: min, maxSide: max, multipleOf },
    defaults: { steps: 1, cfg: 1 },
    profiles: profilesOf(longs),
    remote: {
      provider: PROVIDER,
      endpoint: row.model,
      ...(price === undefined ? {} : { price }),
    },
  }).data;
};

/**
 * The input of a call (`POST /v1beta/models/<model>:generateContent`): the prompt, the aspect ratio and size tier nearest to the frame,
 * the seed, and the staged references (the base of a repaint, then the references) the engine sends as the pictures themselves.
 */
const inputOf = (row: GeminiRow, job: ResolvedJob): RemoteJobPayload['input'] => {
  const frame = drawnSize(job);
  const pictures = [...(job.init === undefined ? [] : [job.init]), ...job.refs];
  return {
    prompt: job.promptResolved,
    aspectRatio: aspectRatioOf(frame),
    imageSize: tierOf(row, frame),
    seed: job.seed,
    ...(pictures.length === 0 ? {} : { references: pictures.map(inputName) }),
  };
};

/** The adapters of Google Gemini's models, one per row, in the rows' order; a row the studio cannot hold fails the start. */
export const geminiAdapters = (): ModelAdapter[] =>
  GEMINI_ROWS.map((row) => rowAdapter(PROVIDER, row, manifestOf, inputOf));
