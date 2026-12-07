import { z } from 'zod';

import { DegridModeSchema, HelperIdSchema, HelperRunnerSchema } from './helper-hub.ts';
import { FrameIdSchema, JobIdSchema, Sha256Schema } from './ids.ts';
import { AuthorSchema, IfNotLoadedSchema } from './request.ts';
import { EngineInputSchema, ResolvedImageSchema } from './resolved-job.ts';

/** The long side, in px, that `upscale-2048` ends at: a frame whose long side is not below it has nothing to upscale. */
export const UPSCALE_LONG_SIDE = 2048;

/** The largest side `ImageScale` takes (the pinned node list): an `upscale` whose target passes it is refused. */
export const UPSCALE_MAX_SIDE = 16384;

/**
 * The id of the small decoder behind the sharp live previews among the targets of `models.files` and `models.download`: a
 * managed model file listed beside the post-processing ones, though no procedure runs on it (the sampler's previewer reads it when
 * the `previews.sharp` setting is on).
 */
export const PREVIEW_DECODER = 'preview-decoder';

/**
 * The procedures that run on an engine. Model-agnostic: the graph of each lives in the
 * engine implementations, never in an adapter. They load a model, so they are the ones `memory.load { postprocess }`
 * names and the engines compile.
 */
export const ENGINE_POSTPROCESS_KINDS = ['upscale-2048', 'upscale', 'cutout', 'restore'] as const;

/**
 * The procedures that own a held model part: `upscale` shares `upscale-2048`'s (one upscaler, one key), so a loop over the parts
 * of the procedures runs over these, not over every kind. `restore` has no default model: its part exists only once a restorer is
 * picked or chosen for a press.
 */
export const HELD_POSTPROCESS_KINDS = ['upscale-2048', 'cutout', 'restore'] as const;

/** The procedure whose part (and `models.files` target) `kind` runs on: `upscale` is `upscale-2048`'s. */
export const heldKindOf = <K extends string>(kind: K): Exclude<K, 'upscale'> | 'upscale-2048' =>
  (kind === 'upscale' ? 'upscale-2048' : kind) as Exclude<K, 'upscale'> | 'upscale-2048';

/** True for the two procedures that run the studio's upscaler (`upscale-2048` and `upscale`): the ones `degrid` and an upscale `helper` mean. */
export const isUpscaleKind = (kind: string): kind is 'upscale-2048' | 'upscale' =>
  kind === 'upscale-2048' || kind === 'upscale';

/**
 * The procedures that are a pixel step on the CPU: no engine, no model, off the GPU lane. `whiten` makes a
 * near-white ground pure `#FFFFFF`.
 */
export const LOCAL_POSTPROCESS_KINDS = ['whiten'] as const;

/**
 * Every post-processing procedure: the engine ones, then the local ones. A kind is also the `mode` of the frame it
 * makes, so it follows the mode-name pattern.
 */
export const POSTPROCESS_KINDS = [...ENGINE_POSTPROCESS_KINDS, ...LOCAL_POSTPROCESS_KINDS] as const;

/**
 * One post-processing procedure: `upscale-2048` is degrid → the picked upscaler → Lanczos to a 2048 long
 * side (`upscale` the same to a size the request names); `cutout` removes the background (the picked cut-out model) into an RGBA PNG of the source's size;
 * `restore` runs a ×1 restorer (JPEG, noise, blur) and keeps the source's size; `whiten` turns a near-white
 * background into pure `#FFFFFF` on the CPU, at the source's size.
 */
export const PostProcessKindSchema = z.enum(POSTPROCESS_KINDS);
/** One post-processing procedure. */
export type PostProcessKind = z.infer<typeof PostProcessKindSchema>;

/** A procedure that runs on an engine (`ENGINE_POSTPROCESS_KINDS`). */
export type EnginePostProcessKind = (typeof ENGINE_POSTPROCESS_KINDS)[number];

/** A procedure that is a local pixel step (`LOCAL_POSTPROCESS_KINDS`): it needs no engine and loads nothing. */
export type LocalPostProcessKind = (typeof LOCAL_POSTPROCESS_KINDS)[number];

/** True for a procedure that runs with no engine: its job never joins the GPU lane. */
export const isLocalPostProcess = (kind: PostProcessKind): kind is LocalPostProcessKind =>
  (LOCAL_POSTPROCESS_KINDS as readonly string[]).includes(kind);

/**
 * The size an `upscale` makes: a factor of the source's sides (`scale`, above 1) or the long side the result ends at (`longSide`,
 * which must be above the frame's), the other side by the aspect. Either way the graph runs the model's own scale and ends with a
 * Lanczos resize to the exact size.
 */
export const UpscaleSizeSchema = z.union([
  z.strictObject({ scale: z.number().gt(1).max(UPSCALE_MAX_SIDE) }),
  z.strictObject({ longSide: z.int().positive().max(UPSCALE_MAX_SIDE) }),
]);
/** The size an `upscale` makes. */
export type UpscaleSize = z.infer<typeof UpscaleSizeSchema>;

/**
 * Input of `postprocess.run`: one frame and the procedure to run on it. The result is a child
 * frame (its `parentId` is `frameId`) in the source frame's thread; an active child of the same
 * procedure and engine build answers from the cache unless `force` is set.
 */
export const PostProcessRequestSchema = z.strictObject({
  frameId: FrameIdSchema,
  kind: PostProcessKindSchema,
  /** The size of an `upscale` (required for it, refused for any other kind). */
  upscale: UpscaleSizeSchema.optional(),
  /**
   * The helper model to run this once, a catalog row id (`upscaler:<file>` for an upscale, `cutout:<file>` for a cut-out, `restorer:<file>` for a restore); absent,
   * the pick of `settings.helpers`. A row whose file is not on this PC is refused (`CONFLICT`, `model-files`).
   */
  helper: HelperIdSchema.optional(),
  /** The degrid of an upscale for this call: `on`, `off`, or `auto` (the setting's meaning); absent, `settings.helpers.degrid`. */
  degrid: DegridModeSchema.optional(),
  /** `user` (the default) or `agent:<name>`. */
  author: AuthorSchema.optional(),
  /** Bypass the cache: a new child frame with a new id. */
  force: z.boolean().optional(),
  /** The policy when the procedure's model is not in memory; absent, the server derives it from the caller (see `GenerationRequest`). */
  ifNotLoaded: IfNotLoadedSchema.optional(),
});
/** Input of `postprocess.run`. */
export type PostProcessRequest = z.infer<typeof PostProcessRequestSchema>;

/**
 * A post-processing request as read back from storage (a stored `Turn`): unknown keys are
 * dropped, so a request written by a newer version still parses. Never validates new input.
 */
export const StoredPostProcessRequestSchema = z.object(
  PostProcessRequestSchema.omit({ ifNotLoaded: true }).shape,
);

/**
 * The helper model a job runs: the file under the kind's folder (`/` between segments), what runs it, its name for the job row and
 * the frame, the sha256 of its content (the frame key's part when it is not the kind's default), and the working room its gate asks
 * for beyond the weights (the row's `activationMb`).
 */
export const PostProcessHelperSchema = z.object({
  file: z.string().min(1),
  runner: HelperRunnerSchema.exclude(['previewer']),
  name: z.string().min(1),
  sha256: Sha256Schema,
  /** The files beside the primary one, by the role the runner names them by (SeedVR2's `vae`): each with its place under its folder and its content's sha256. Absent for a model of one file. */
  companions: z
    .record(z.string().min(1), z.object({ file: z.string().min(1), sha256: Sha256Schema }))
    .optional(),
  activationMb: z.int().positive().optional(),
});
/** The helper model a job runs. */
export type PostProcessHelper = z.infer<typeof PostProcessHelperSchema>;

/**
 * What a post-processing job carries beyond a generation job's resolved parameters: the
 * procedure, the source image (a frame) and the base file name its child gets (the source's
 * name plus the procedure's suffix, e.g. `red-scarf_qwen21_s201_2048`; a clash adds `_v2`).
 * Stored with the job row, so it is not strict: unknown keys from a newer writer are dropped.
 */
export const PostProcessWorkSchema = z.object({
  kind: PostProcessKindSchema,
  source: ResolvedImageSchema,
  /** The helper model the job runs, fixed at submit (a pick made later changes no queued job). Absent: today's model of the kind. */
  helper: PostProcessHelperSchema.optional(),
  /** The upscale runs with no degrid. Absent: with it. */
  degrid: z.literal(false).optional(),
  baseName: z.string().min(1),
  /**
   * The source is an imported picture: there are no generation parameters to inherit, so the child
   * is saved with `origin: 'imported'`. Absent for a generated source.
   */
  plain: z.literal(true).optional(),
});
/** What a post-processing job carries. */
export type PostProcessWork = z.infer<typeof PostProcessWorkSchema>;

/**
 * What core hands an engine's `postProcess`: the procedure, the staged
 * source image and the size the output must have. The engine builds its own graph or
 * pipeline from it; the output size is decided once, in core. A local procedure never reaches an engine.
 */
export const EnginePostJobSchema = z.object({
  jobId: JobIdSchema,
  kind: z.enum(ENGINE_POSTPROCESS_KINDS),
  /** The source image to stage, under its content-hash name. */
  input: EngineInputSchema,
  /** The source's pixel size. */
  source: z.strictObject({ width: z.int().positive(), height: z.int().positive() }),
  /** The size the output PNG must have. */
  target: z.strictObject({ width: z.int().positive(), height: z.int().positive() }),
  /**
   * The picture carries an alpha channel the procedure must keep (the child frame is recorded transparent). Absent for an
   * opaque one; a graph then stays as it was.
   */
  transparent: z.literal(true).optional(),
  /** The helper model to run in place of the kind's default (an upscaler or a cut-out), or the restorer a `restore` runs; absent, today's model. */
  helper: PostProcessHelperSchema.optional(),
  /** The upscale runs with no degrid; absent, with it. */
  degrid: z.literal(false).optional(),
  /** A job of the anonymous session: same meaning as `EngineJob.session` (the source's bytes ride `input.bytes`). */
  session: z.literal(true).optional(),
});
/** What core hands an engine's `postProcess`. */
export type EnginePostJob = z.infer<typeof EnginePostJobSchema>;
