import { drawnSize, engineJobOf, ManifestSchema } from '@onart/contracts';

import type {
  EngineJob,
  Manifest,
  ModelAdapter,
  RemoteJobPayload,
  ResolvedJob,
} from '@onart/contracts';

/**
 * The input a FLUX-family text-to-image endpoint takes on fal's queue API (fal's own OpenAPI of `fal-ai/flux/dev`): the prompt,
 * the size as a width and a height, the steps and guidance, and the seed. One picture, as a PNG, with fal's safety checker on:
 * a flagged picture comes back black, and the engine turns that into the failure `refused`.
 */
const inputOf = (job: ResolvedJob): RemoteJobPayload['input'] => {
  const { width, height } = drawnSize(job);
  return {
    prompt: job.promptResolved,
    image_size: { width, height },
    num_inference_steps: job.steps,
    guidance_scale: job.cfg,
    seed: job.seed,
    num_images: 1,
    output_format: 'png',
    enable_safety_checker: true,
  };
};

/**
 * The adapter of one row (a manifest with a `remote` block, as data): `buildJob` is pure and returns `{ endpoint, input }` for
 * the provider's engine. It reads the resolved job and the row, nothing else.
 * @throws {Error} when the row is not a remote manifest.
 */
export const makeFalAdapter = (row: unknown): ModelAdapter => {
  const manifest: Manifest = ManifestSchema.parse(row);
  const { remote } = manifest;
  if (remote === undefined) {
    throw new Error(`${manifest.id} is not a remote model`);
  }
  return {
    manifest,
    buildJob(job: ResolvedJob): EngineJob {
      const payload: RemoteJobPayload = { endpoint: remote.endpoint, input: inputOf(job) };
      return engineJobOf(job, manifest.engine, payload);
    },
  };
};
