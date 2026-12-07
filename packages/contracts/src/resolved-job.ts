import { z } from 'zod';

import { ResolvedDetailSchema, ResolvedFeatherSchema, ResolvedRemoveSchema } from './area-mask.ts';
import { AreaPictureSchema } from './area-pictures.ts';
import { CardIdSchema, FrameIdSchema, JobIdSchema, Sha256Schema, SlugSchema } from './ids.ts';
import { ImageInputNameSchema } from './image-input.ts';
import { KnobValuesSchema } from './knob.ts';
import { LayoutBoxesSchema } from './layout-boxes.ts';
import { ResolvedFilesSchema } from './manifest-sources.ts';
import {
  CfgSchema,
  EngineKindSchema,
  ModeNameSchema,
  ModelIdSchema,
  ProfileNameSchema,
} from './manifest.ts';
import { WindowsAbsolutePathSchema } from './paths.ts';
import { ImageRefSchema, SeedSchema } from './request.ts';

import type { FrameId } from './ids.ts';

/**
 * An input image after resolution: what it was, its content hash, where it lies and its
 * pixel size (a `firstRef` mode takes its output size from the first ref).
 */
export const ResolvedImageSchema = z.object({
  ref: ImageRefSchema,
  sha256: Sha256Schema,
  path: WindowsAbsolutePathSchema,
  width: z.int().positive(),
  height: z.int().positive(),
});
/** An input image after resolution. */
export type ResolvedImage = z.infer<typeof ResolvedImageSchema>;

/**
 * A LoRA after resolution: catalog name (relative to its `loras` folder), hash, strength. `encoder` is set only when the file holds
 * text-encoder tensors and the model's graph can take them: the adapter then applies both halves, a picture of its own under a frame
 * key of its own. Absent otherwise, so a LoRA with no encoder half keeps the frame key it always had.
 */
export const ResolvedLoraSchema = z.object({
  name: z.string().min(1),
  sha256: Sha256Schema,
  strength: z.number(),
  encoder: z.literal(true).optional(),
});
/** A LoRA after resolution. */
export type ResolvedLora = z.infer<typeof ResolvedLoraSchema>;

/** The box an engine draws for a frame whose exact size is off the model's grid, and where the frame lies in it. */
export const DrawBoxSchema = z.object({
  width: z.int().positive(),
  height: z.int().positive(),
  left: z.int().nonnegative(),
  top: z.int().nonnegative(),
  scaled: z.literal(true).optional(),
});
/** The box an engine draws for a frame whose exact size is off the model's grid. */
export type DrawBox = z.infer<typeof DrawBoxSchema>;

/**
 * One seed of a request with every parameter settled: the output of core's
 * resolver and the input of an adapter's `buildJob`. Everything the frame key hashes is here.
 * `sampler` / `scheduler` are absent only when the manifest leaves them to the adapter.
 */
export const ResolvedJobSchema = z.object({
  jobId: JobIdSchema,
  model: ModelIdSchema,
  adapterVersion: z.string().min(1),
  mode: ModeNameSchema,
  profile: ProfileNameSchema,
  /** The prompt as the author typed it. */
  prompt: z.string(),
  /** The prompt after the style and the dialect: what goes to the model. Holds `style`, so the frame key differs between two styles. */
  promptResolved: z.string(),
  /** The style paragraph appended to the prompt, as the request carried it (trimmed); absent = none. */
  style: z.string().min(1).optional(),
  negative: z.string(),
  /** The topic of the file name, when the request named one; not hashed into the key. */
  topic: SlugSchema.optional(),
  seed: SeedSchema,
  /**
   * The size the frame is rendered at. In a `firstRef` mode it is `firstRefSize` of the first ref at the area unless the
   * request asked a shape of its own: an adapter that sees another size samples on an empty latent of it.
   */
  width: z.int().positive(),
  height: z.int().positive(),
  /**
   * The side of the square a `firstRef` mode lays the first ref's proportion on (`firstRefSize`'s second argument), a
   * multiple of 32; present only when the request set the area (`size`). Absent: the
   * profile's `longSide`. Not in the frame key: `width` and `height` already are.
   */
  areaSide: z.int().positive().optional(),
  /**
   * The box the engine draws when the frame's exact size is off the model's grid (`drawBox`): the smallest grid-aligned size that
   * covers the frame, and where the frame sits in it (`left` / `top`), so the saved picture is cut from the drawn one. Absent when
   * the frame is on the grid. `scaled`: the adapter scales a base into the box and gives the frame's own size back. Not in the
   * frame key: `width` and `height` already are.
   */
  draw: DrawBoxSchema.optional(),
  steps: z.int().positive(),
  cfg: CfgSchema,
  sampler: z.string().min(1).optional(),
  scheduler: z.string().min(1).optional(),
  /**
   * The model's own knobs that depart from their defaults (`knobDepartures`); absent when none does, so a job with every knob at the
   * graph's own value is the job it was before knobs. In the frame key.
   */
  params: KnobValuesSchema.optional(),
  strength: z.number().min(0).max(1).optional(),
  transparent: z.boolean(),
  refs: z.array(ResolvedImageSchema),
  init: ResolvedImageSchema.optional(),
  mask: ResolvedImageSchema.optional(),
  /**
   * The detail pass (`GenerationRequest.detail`): its strength and the box of each green area of the mask, read once at submit. The
   * frame is then the init image's own size. Absent when the request asked none, so a job made before detail areas is unchanged.
   * In the frame key.
   */
  detail: ResolvedDetailSchema.optional(),
  /**
   * The remove pass (`GenerationRequest.remove`): the text the mask's blue areas are redrawn from and whether edit areas follow it.
   * The job's `prompt` is the area edit's text. Absent when the request asked none, so a job made before it is unchanged. In the frame key.
   */
  remove: ResolvedRemoveSchema.optional(),
  /**
   * The layout boxes of the request (`GenerationRequest.boxes`): the job's `promptResolved` already holds them as the layout caption
   * (`layoutCaption`). Absent when the request carried none, so a job made before them is unchanged. In the frame key.
   */
  boxes: LayoutBoxesSchema.optional(),
  /**
   * The feather of the area edit's and the remove pass's soft masks where their smallest painted area is small (`featherRadius`);
   * absent where every area is large, so a job of large areas is unchanged. In the frame key.
   */
  feather: ResolvedFeatherSchema.optional(),
  /** The pictures of the mode's named inputs, by name (`ManifestMode.images`); absent when the request named none, so a job made before them is unchanged. In the frame key. */
  images: z.record(ImageInputNameSchema, z.array(ResolvedImageSchema)).optional(),
  loras: z.array(ResolvedLoraSchema),
  /**
   * The model files the graph loads, by role: the variant and the sha256 of its file. Present exactly when
   * the manifest has `sources`; core fills it at submit, so a queued job keeps the variant it was submitted with.
   * Absent on a stub job and on a job row written before variants: an adapter then loads the defaults. In the frame key.
   */
  files: ResolvedFilesSchema.optional(),
  parentId: FrameIdSchema.optional(),
  /**
   * The card whose new version this job makes (`asVersion` with a base of the project, every post-processing job), or the
   * card its request founded (`batch`); the frame is filed into it. Not in the frame key: where a picture is filed is not what
   * it shows.
   */
  cardId: CardIdSchema.optional(),
  /**
   * Set on each job of a request of several seeds with no base: the job fills the card its request founded (`cardId`, a `crd_`
   * id given at submit), the first of the request's frames to finish becomes the card's main and every later one a version.
   * Absent on every other job. Not in the frame key: where a picture is filed is not what it shows.
   */
  batch: z.literal(true).optional(),
  /** The frame whose request this job repeats on another model (the request's `of`). Not in the frame key. */
  of: FrameIdSchema.optional(),
});
/** One seed of a request with every parameter settled. */
export type ResolvedJob = z.infer<typeof ResolvedJobSchema>;

/** A file the engine must stage before the run, under the name the payload refers to. */
export const EngineInputSchema = z.object({
  /** File name inside the engine's input folder, e.g. `<sha256>.png`. */
  name: z.string().min(1),
  sha256: Sha256Schema,
  source: WindowsAbsolutePathSchema,
  /**
   * The picture itself, for a picture that is not a plain file at `source` (a session picture is sealed there): the
   * engine keeps these bytes in its memory for a `session` job and stages no file. Filled by core at run time, never by an
   * adapter, and never stored.
   */
  bytes: z.custom<Uint8Array>((value) => value instanceof Uint8Array).optional(),
});
/** A file the engine must stage before the run. */
export type EngineInput = z.infer<typeof EngineInputSchema>;

/**
 * What an adapter hands to an engine: the engine kind, its own payload
 * (for `comfy`, an API-format graph) and the input files to stage. Core's `Engine` port runs it.
 */
export const EngineJobSchema = z.object({
  jobId: JobIdSchema,
  engine: EngineKindSchema,
  payload: z.record(z.string(), z.unknown()),
  inputs: z.array(EngineInputSchema),
  /**
   * A warm-up run (`system.load`): the engine loads the graph's models into memory and writes nothing
   * to `output\` and returns no files. Set by core after the adapter built the job; an adapter never sets it.
   */
  warm: z.literal(true).optional(),
  /**
   * A job of the anonymous session: the engine leaves nothing readable on its disk. Its inputs arrive as
   * `EngineInput.bytes` (kept in the engine's memory, never staged), and its picture comes back as `EngineResult.picture`
   * instead of a file in `output\`. Set by core when it runs the job, never by an adapter.
   */
  session: z.literal(true).optional(),
  /**
   * The pictures the graph's area passes show apart (`PreviewImage` nodes the engine reports among its files), set by an adapter only
   * when `buildJob` was asked for them; never part of the `ResolvedJob`, so no frame key or stored job holds them.
   */
  pictures: z.array(AreaPictureSchema).optional(),
  /**
   * What is left of this month's spend limit for the job's paid call, in dollars (no field: no limit is set). Set by core when it runs a
   * job on a provider that quotes each call, which judges the quote against it before anything is sent; never by an adapter.
   */
  spendLeft: z.number().nonnegative().optional(),
});
/** What an adapter hands to an engine. */
export type EngineJob = z.infer<typeof EngineJobSchema>;

/** The size an adapter draws a job at: its draw box, else the frame's own size. */
export const drawnSize = (
  job: Pick<ResolvedJob, 'width' | 'height' | 'draw'>,
): { width: number; height: number } => ({
  width: job.draw?.width ?? job.width,
  height: job.draw?.height ?? job.height,
});

/** The name an input image gets in the engine's input folder: its sha256 and its own extension. */
export const inputName = (image: ResolvedImage): string => {
  const extension = /\.([A-Za-z0-9]{1,5})$/.exec(image.path)?.[1]?.toLowerCase() ?? 'png';
  return `${image.sha256}.${extension}`;
};

/**
 * Every picture a job reads, in staging order: the refs, then the init image, then the mask, then each named input. The one list the
 * engine's staging (`engineInputsOf`), core's session-bytes map and {@link jobReads} are built from, so no door drops one.
 */
export const jobImages = (
  job: Pick<ResolvedJob, 'refs' | 'init' | 'mask' | 'images'>,
): ResolvedImage[] => [
  ...job.refs,
  ...(job.init === undefined ? [] : [job.init]),
  ...(job.mask === undefined ? [] : [job.mask]),
  ...Object.values(job.images ?? {}).flat(),
];

/**
 * The frames a job reads: its {@link jobImages} (a ref, the init image or the mask) and, for a post-processing job, its `source`;
 * each once, in that order. An asset (an upload that is no frame) is not among them. The one list core's frames-in-use check
 * (`makeFramesInUse`) and `Job.reads` are built from, so the studio's refusal and the window's reading never differ.
 */
export const jobReads = (
  job: Pick<ResolvedJob, 'refs' | 'init' | 'mask' | 'images'>,
  source?: ResolvedImage,
): FrameId[] => {
  const images = [...jobImages(job), ...(source === undefined ? [] : [source])];
  const frames = images.flatMap(({ ref }) => {
    const frame = FrameIdSchema.safeParse(ref);
    return frame.success ? [frame.data] : [];
  });
  return [...new Set(frames)];
};

/** The files the engine stages for a job: {@link jobImages}, each once, under its {@link inputName}. */
export const engineInputsOf = (job: ResolvedJob): EngineInput[] => {
  const inputs = new Map<string, EngineInput>();
  for (const image of jobImages(job)) {
    const name = inputName(image);
    inputs.set(name, { name, sha256: image.sha256, source: image.path });
  }
  return [...inputs.values()];
};

/** The engine job an adapter returns from `buildJob`: the job's id, the engine's `payload` and the staged images. */
export const engineJobOf = (
  job: ResolvedJob,
  engine: EngineJob['engine'],
  payload: EngineJob['payload'],
): EngineJob => ({ jobId: job.jobId, engine, payload, inputs: engineInputsOf(job) });
