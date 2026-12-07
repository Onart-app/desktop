import { drawnSize, nearestListedSize } from '@onart/contracts';

import {
  dimensionsReach,
  listReach,
  manifestOfRow,
  nearestRatio,
  rowAdapter,
  seedWithin,
} from './remote-model-kit.ts';
import { REPLICATE_ROWS } from './replicate-rows.ts';

import type { Manifest, ModelAdapter, RemoteJobPayload, ResolvedJob } from '@onart/contracts';
import type { ReplicateRow } from './replicate-rows.ts';

/** The provider's id of Replicate in a manifest, its `engine` and the prefix of every model's id. */
const PROVIDER = 'replicate';

/** The bounds of the sides of a frame for a model that draws its own size from a ratio: a nominal size on the studio's own grid. */
const RATIO_SIDES = { min: 256, max: 2048, step: 16 } as const;

/** The bounds of a frame's sides and the long sides its profiles are drawn at, from how the model takes a size; no profile is drawn below the model's smallest side. */
const reachOf = (row: ReplicateRow) => {
  const reach =
    row.size.kind === 'dimensions'
      ? dimensionsReach(row.size)
      : row.size.kind === 'list'
        ? listReach(row.size.values)
        : dimensionsReach(RATIO_SIDES);
  const [sketch, standard, detail] = reach.longs;
  return {
    ...reach,
    longs: [
      Math.max(sketch, reach.min),
      Math.max(standard, reach.min),
      Math.max(detail, reach.min),
    ] as const,
  };
};

/** The manifest of one row: a remote model that draws from a text; `undefined` when the studio cannot hold its names. */
const manifestOf = (row: ReplicateRow): Manifest | undefined =>
  manifestOfRow({
    provider: PROVIDER,
    id: row.id,
    name: row.name,
    endpoint: row.model,
    reach: reachOf(row),
    seed: row.seed === true,
    price: row.price,
    sizes: row.size.kind === 'list' ? row.size.values : undefined,
  });

/** The size as the model's schema takes it: its width and height, the listed ratio or the listed size nearest to the frame. */
const sizeOf = (row: ReplicateRow, frame: { width: number; height: number }) => {
  switch (row.size.kind) {
    case 'dimensions':
      return { width: frame.width, height: frame.height };
    case 'ratio':
      return { aspect_ratio: nearestRatio(row.size.ratios, frame) };
    case 'list':
      return { size: nearestListedSize(row.size.values, frame) };
  }
};

/** The input of a call (`POST /v1/models/<owner>/<name>/predictions`): the prompt, the fields the row always sets, the size and the seed. */
const inputOf = (row: ReplicateRow, job: ResolvedJob): RemoteJobPayload['input'] => ({
  prompt: job.promptResolved,
  ...row.fixed,
  ...sizeOf(row, drawnSize(job)),
  ...(row.seed === true ? { seed: seedWithin(row.seedRange, job.seed) } : {}),
});

/** The adapters of Replicate's models, one per row, in the rows' order; a row the studio cannot hold fails the start. */
export const replicateAdapters = (): ModelAdapter[] =>
  REPLICATE_ROWS.map((row) => rowAdapter(PROVIDER, row, manifestOf, inputOf));
