import {
  drawnSize,
  EDIT_MODE,
  inputName,
  ManifestSchema,
  REMOTE_PROVIDER_FACTS,
} from '@onart/contracts';

import { dimensionsReach, profilesOf, remoteModelId, rowAdapter } from './remote-model-kit.ts';
import { RUNWARE_ROWS } from './runware-rows.ts';

import type { Manifest, ModelAdapter, RemoteJobPayload, ResolvedJob } from '@onart/contracts';
import type { RunwareRow } from './runware-rows.ts';

/** The provider's id of Runware in a manifest, its `engine` and the prefix of every model's id. */
const PROVIDER = 'runware';

/** The manifest of one row: a remote model that draws from a text and, where the row says so, edits with references; `undefined` when the studio cannot hold its names. */
const manifestOf = (row: RunwareRow): Manifest | undefined => {
  const { min, max, multipleOf, longs } = dimensionsReach(row.size);
  const service = REMOTE_PROVIDER_FACTS.runware.name;
  return ManifestSchema.safeParse({
    id: remoteModelId(PROVIDER, row.slug),
    version: '1.0.0',
    label: `${row.name} (${service})`,
    engine: PROVIDER,
    license: {
      name: `${row.name} on ${service}`,
      commercial: 'unknown',
      note: `Runs on ${service}’s servers and is billed by ${service}; the model’s own licence has not been checked.`,
    },
    modes: {
      t2i: { label: 'Text to image' },
      ...(row.edit === undefined
        ? {}
        : {
            [EDIT_MODE]: {
              label: 'Edit',
              refs: { min: 1, max: row.edit },
              size: 'firstRef' as const,
            },
          }),
    },
    features: { negative: false, transparent: false, seed: row.seed === true },
    limits: { minSide: min, maxSide: max, multipleOf },
    defaults: { steps: 1, cfg: 1 },
    profiles: profilesOf(longs),
    remote: {
      provider: PROVIDER,
      endpoint: row.model,
      ...(row.price === undefined ? {} : { price: row.price }),
    },
  }).data;
};

/**
 * The input of a call (one `imageInference` task): the prompt, the size and the seed where the model takes one, and the references by
 * name (the engine turns them into the pictures). Nothing else rides: a field the model's schema holds but the studio has no control for
 * is left to the service's own default, which is also what its price is stated at.
 */
const inputOf = (row: RunwareRow, job: ResolvedJob): RemoteJobPayload['input'] => {
  const { width, height } = drawnSize(job);
  return {
    positivePrompt: job.promptResolved,
    width,
    height,
    ...(row.seed === true ? { seed: job.seed } : {}),
    ...(job.refs.length === 0 || row.edit === undefined
      ? {}
      : { references: job.refs.map(inputName) }),
  };
};

/** The adapters of Runware's models, one per row, in the rows' order; a row the studio cannot hold fails the start. */
export const runwareAdapters = (): ModelAdapter[] =>
  RUNWARE_ROWS.map((row) => rowAdapter(PROVIDER, row, manifestOf, inputOf));
