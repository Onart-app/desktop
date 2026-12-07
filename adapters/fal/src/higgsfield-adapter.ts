import { drawnSize } from '@onart/contracts';

import { HIGGSFIELD_PLAIN_LONG, HIGGSFIELD_ROWS } from './higgsfield-rows.ts';
import {
  dimensionsReach,
  manifestOfRow,
  nearest,
  nearestRatio,
  rowAdapter,
  seedWithin,
} from './remote-model-kit.ts';

import type { Manifest, ModelAdapter, RemoteJobPayload, ResolvedJob } from '@onart/contracts';
import type { HiggsfieldRow, HiggsfieldTier } from './higgsfield-rows.ts';

/** The provider's id of Higgsfield in a manifest, its `engine` and the prefix of every model's id. */
const PROVIDER = 'higgsfield';

/** The smallest side and the grid of a frame for a model that draws its own size from a ratio and a tier: a nominal size on the studio's own grid. */
const SIDES = { min: 256, step: 16 } as const;

/** The long side the model's largest tier stands for: the bound of the frames the studio draws for it. */
const topLongOf = (row: HiggsfieldRow): number =>
  Math.max(...(row.tiers?.map((tier) => tier.long) ?? [HIGGSFIELD_PLAIN_LONG]));

/** The manifest of one row: a remote model that draws from a text; `undefined` when the studio cannot hold its names. */
const manifestOf = (row: HiggsfieldRow): Manifest | undefined =>
  manifestOfRow({
    provider: PROVIDER,
    id: row.id,
    name: row.name,
    endpoint: row.model,
    reach: dimensionsReach({ ...SIDES, max: topLongOf(row) }),
    seed: row.seed !== undefined,
  });

/** The tier of the row nearest to the frame's long side, by how far their logarithms lie apart. */
const tierOf = (
  tiers: readonly HiggsfieldTier[],
  frame: { width: number; height: number },
): HiggsfieldTier | undefined =>
  nearest(tiers, (tier) => Math.abs(Math.log(tier.long / Math.max(frame.width, frame.height))));

/**
 * The input of a call (`POST /<model path>`, and the same body to `POST /estimate/<model path>`): the prompt, the fields the row always
 * sets, the listed ratio nearest to the frame and the tier nearest to its size, and the seed folded into the model's range. One image
 * a call: the rows that take a batch ask for one.
 */
const inputOf = (row: HiggsfieldRow, job: ResolvedJob): RemoteJobPayload['input'] => {
  const frame = drawnSize(job);
  const tier = row.tiers === undefined ? undefined : tierOf(row.tiers, frame);
  return {
    prompt: job.promptResolved,
    ...row.fixed,
    aspect_ratio: nearestRatio(row.ratios, frame),
    ...(tier === undefined ? {} : { resolution: tier.value }),
    ...(row.seed === undefined ? {} : { seed: seedWithin(row.seed, job.seed) }),
  };
};

/** The adapters of Higgsfield's models, one per row, in the rows' order; a row the studio cannot hold fails the start. */
export const higgsfieldAdapters = (): ModelAdapter[] =>
  HIGGSFIELD_ROWS.map((row) => rowAdapter(PROVIDER, row, manifestOf, inputOf));
