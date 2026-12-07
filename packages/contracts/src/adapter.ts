import { z } from 'zod';

import type { Manifest } from './manifest.ts';
import type { EngineJob, ResolvedJob } from './resolved-job.ts';

/** Where a part of a model runs: on the graphics card or on the processor. */
export const DeviceSchema = z.enum(['gpu', 'cpu']);
/** Where a part of a model runs. */
export type Device = z.infer<typeof DeviceSchema>;

/**
 * Where the parts of a model that can move run for one job. It is how the job is run, not what
 * the picture is: it never enters the `ResolvedJob`, the frame key, the job row or the sidecar. Only what an engine can switch
 * per job is here: the text encoder (ComfyUI's `CLIPLoader` `device`); the VAE and the diffusion model need an engine restart.
 */
export interface RunPlacement {
  /** Where the text encoder runs; `gpu` is the engine's default placement. */
  readonly textEncoder: Device;
}

/**
 * What a caller asks of `buildJob` beside the job: how the job is built, never what it draws, so it never enters the `ResolvedJob`, the
 * frame key, the job row or the sidecar. With `pictures` the area passes also preview what they drew (`EngineJob.pictures`).
 */
export interface BuildOptions {
  readonly pictures?: true;
}

/**
 * A model adapter: its validated manifest and a pure builder of the engine
 * job. An adapter package depends on `@onart/contracts` only.
 */
export interface ModelAdapter {
  readonly manifest: Manifest;
  /**
   * Builds the engine job for one resolved seed; pure, no I/O. `placement` says where the movable parts run
   * (absent = everything on the engine's default, the GPU); an adapter ignores a part it cannot move. Which file each
   * role loads is `job.files`: the adapter names the variant the job carries (`roleVariant`), the role's
   * default when `files` or the role is absent (a job row written before variants). A text encoder variant's `cpu`
   * flag decides whether the studio offers the switch at all, and the studio passes `cpu` only for such a variant. `options` says how to
   * build it ({@link BuildOptions}); an adapter with no area passes ignores it.
   */
  buildJob(job: ResolvedJob, placement?: RunPlacement, options?: BuildOptions): EngineJob;
}
