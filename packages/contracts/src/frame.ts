import { z } from 'zod';

import {
  ASSET_FORMATS,
  ImportRefusalReasonSchema,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_FILES,
} from './asset.ts';
import { FileBytesSchema } from './download.ts';
import {
  CardIdSchema,
  FrameIdSchema,
  JobIdSchema,
  ProjectIdSchema,
  Sha256Schema,
  SlugSchema,
  ThreadIdSchema,
  TimestampSchema,
  TurnIdSchema,
  WorkspaceIdSchema,
} from './ids.ts';
import { ImageInputNameSchema } from './image-input.ts';
import { KnobValuesSchema } from './knob.ts';
import { CfgSchema, ModeNameSchema, ModelIdSchema, ProfileNameSchema } from './manifest.ts';
import { ResolvedFilesSchema } from './manifest-sources.ts';
import { PathPairSchema } from './paths.ts';
import { CommentSchema, VoteSchema } from './pick.ts';
import { FrameProviderSchema } from './remote-provider.ts';
import { AuthorSchema, SeedSchema } from './request.ts';
import { ResolvedLoraSchema } from './resolved-job.ts';

import type { CardId } from './ids.ts';

export { CardIdSchema } from './ids.ts';
export type { CardId } from './ids.ts';

/** The sidecar format version; a change to the sidecar shape bumps it. */
export const SIDECAR_VERSION = 1;

/**
 * What a picture's ground is: `white` when most of its outer ring is near white (the picture flattened on white), `other` when it is
 * not. A frame filed before the fact was kept has none, and a procedure that needs it reads the picture.
 */
export const GroundSchema = z.enum(['white', 'other']);
/** What a picture's ground is. */
export type Ground = z.infer<typeof GroundSchema>;

/**
 * The `mode` of a frame `frames.crop` made: a pixel cut of its `parentId` that takes the generation parameters of the frame it
 * comes from, as a post-processing child does. It is no `PostProcessKind`: nothing runs, so there is no job and no queue.
 */
export const CROP_MODE = 'crop';

/** What a generated and an imported sidecar share: identity, place, size, lineage and files. */
const SidecarBase = z.object({
  sidecarVersion: z.literal(SIDECAR_VERSION),
  id: FrameIdSchema,
  key: Sha256Schema,
  /** sha256 of the image file itself: what a frame used as a ref or init is hashed as. */
  imageSha256: Sha256Schema,
  projectId: ProjectIdSchema,
  threadId: ThreadIdSchema,
  turnId: TurnIdSchema,
  author: AuthorSchema,
  /** `import` on an uploaded picture; the procedure (`upscale-2048`, `cutout`) on a child of one. */
  mode: ModeNameSchema,
  /** The oriented size (EXIF orientation applied) of an imported picture. */
  width: z.int().positive(),
  height: z.int().positive(),
  transparent: z.boolean(),
  /** The picture's ground, read when the frame was filed; absent on a frame filed before (no migration). */
  ground: GroundSchema.optional(),
  parentId: FrameIdSchema.nullable(),
  /**
   * The helper model that made a post-processed child (an upscaler or a cut-out): its name and the sha256 of its content. Absent on
   * every other frame and on a child made before the pick, which reads as it always did.
   */
  helper: z
    .object({
      name: z.string().min(1),
      sha256: Sha256Schema,
      /** The sha256 of each file beside the primary one, by role; absent for a model of one file. */
      files: z.record(z.string().min(1), Sha256Schema).optional(),
    })
    .optional(),
  warnings: z.array(z.string()),
  createdAt: TimestampSchema,
  /** The image file (PNG for a generated frame; PNG, JPEG or WebP, as uploaded, for an imported one). */
  files: z.object({ image: PathPairSchema, sidecar: PathPairSchema }),
  /**
   * Where a trashed frame came from: the image's path relative to its project's output root, with
   * backslashes (`main\a_s1.png`). Set while the frame lies in the shared trash, gone once it is restored. Not `origin`:
   * that key tells a generated frame from an imported one. `card: true` marks a frame trashed together with its whole card:
   * its card's list of the trash folds it under the card's main; a version trashed alone has no `card` and
   * stays a tile of its own there.
   */
  trashedFrom: z.object({ path: z.string().min(1), card: z.literal(true).optional() }).optional(),
});

/**
 * A frame the studio generated: everything the engine run needs to be
 * reproduced. `origin` defaults to `generated`, so sidecars and index rows written before plan
 * 3.40 (which have no `origin`) read as generated.
 */
export const GeneratedSidecarSchema = SidecarBase.extend({
  origin: z.literal('generated').default('generated'),
  /** The job that made the frame; absent on a frame kept from the anonymous session: its job went with the session. */
  jobId: JobIdSchema.optional(),
  model: ModelIdSchema,
  adapterVersion: z.string().min(1),
  engineVersion: z.string().min(1),
  /** The extra start flags the engine ran with (`engine.flags`), when it had any: a flag can change a picture and the key does not name it. */
  engineFlags: z.array(z.string()).optional(),
  profile: ProfileNameSchema,
  prompt: z.string(),
  promptResolved: z.string(),
  /** The style paragraph appended to `prompt`; absent = none. `promptResolved` holds it too. */
  style: z.string().min(1).optional(),
  negative: z.string(),
  /** The topic the file name starts with, when the request named one (else the thread slug). */
  topic: SlugSchema.optional(),
  /**
   * The frame whose request this one repeats on another model (the request's `of`); absent on every other frame. Not `parentId`
   * (a base) and not `cardId` (versions of one base), and not in the frame key.
   */
  of: FrameIdSchema.optional(),
  seed: SeedSchema,
  steps: z.int().positive(),
  /**
   * The steps the frame was made with when the rest were skipped (`jobs.skip`), and the steps its sampler pass had (fewer than
   * `steps`, the requested count the frame key keeps, on an img2img or a `denoise` pass): written together, only on a skip.
   * Absent = every step ran.
   */
  stepsDone: z.int().positive().optional(),
  stepsTotal: z.int().positive().optional(),
  cfg: CfgSchema,
  sampler: z.string().min(1).optional(),
  scheduler: z.string().min(1).optional(),
  /** The model's own knobs that departed from their defaults (`ResolvedJob.params`); absent = all at the graph's own value. */
  params: KnobValuesSchema.optional(),
  strength: z.number().min(0).max(1).optional(),
  /** sha256 of each ref, in request order. */
  refs: z.array(Sha256Schema),
  init: Sha256Schema.optional(),
  mask: Sha256Schema.optional(),
  /** sha256 of each picture of a named input, by name, in request order; absent when the job named none. */
  images: z.record(ImageInputNameSchema, z.array(Sha256Schema)).optional(),
  loras: z.array(ResolvedLoraSchema),
  /**
   * The model files the engine loaded, by role: variant id and sha256; absent on a frame made before variants.
   * Not `files`: that key holds the paths of the image and the sidecar.
   */
  modelFiles: ResolvedFilesSchema.optional(),
  timings: z.object({ queueMs: z.int().nonnegative(), runMs: z.int().nonnegative() }),
  /** The provider's server that drew the frame and the id it gave the call; absent on a frame drawn on this PC. */
  provider: FrameProviderSchema.optional(),
});
/** The sidecar of a generated frame. */
export type GeneratedSidecar = z.infer<typeof GeneratedSidecarSchema>;

/**
 * What the studio knows of a picture the user brought: where its content comes from, not
 * how the file arrived, so a 2048 or cut-out child of an imported picture is `imported` too. No model, prompt,
 * seed or parameters. `upload` marks a picture that came in through `frames.import` (the file name as sent,
 * the stored format, the byte size); a child made by a procedure has none and keeps its `jobId`.
 */
export const ImportedSidecarSchema = SidecarBase.extend({
  origin: z.literal('imported'),
  jobId: JobIdSchema.optional(),
  upload: z
    .object({
      name: z.string().min(1).max(255),
      format: z.enum(ASSET_FORMATS),
      bytes: FileBytesSchema,
    })
    .optional(),
});
/** The sidecar of an imported frame. */
export type ImportedSidecar = z.infer<typeof ImportedSidecarSchema>;

/**
 * The JSON written next to every frame's image, a union by `origin`. A sidecar holds everything a frame row needs,
 * so the DB could be rebuilt from sidecars (no command does it). Unknown keys are dropped on read.
 */
export const FrameSidecarSchema = z.discriminatedUnion('origin', [
  GeneratedSidecarSchema,
  ImportedSidecarSchema,
]);
/** The JSON written next to every frame's image. */
export type FrameSidecar = z.infer<typeof FrameSidecarSchema>;

/**
 * Reads a sidecar's JSON. A sidecar written before the user's author was named `user` carries its old name, which reads as `user`
 * (the file is rewritten only when its frame is next written).
 * @throws {z.ZodError} when the document is no sidecar.
 */
export function parseFrameSidecar(raw: unknown): FrameSidecar {
  const old = typeof raw === 'object' && raw !== null && 'author' in raw && raw.author === 'lead';
  return FrameSidecarSchema.parse(old ? { ...raw, author: 'user' } : raw);
}

/**
 * A frame is `active`, moved to `_trash/` (`trashed`, can be restored) or `purged`: the user
 * deleted its files for good from the trash (`frames.purge`). A purged frame
 * keeps its row (history, jobs, journal) but no file, and no list, count or cache lookup sees it.
 */
export const FrameStatusSchema = z.enum(['active', 'trashed', 'purged']);
/** A frame's status. */
export type FrameStatus = z.infer<typeof FrameStatusSchema>;

/**
 * The index's fields beside the sidecar's: status, vote, favourite and comment; the card the frame belongs to;
 * and, on a trashed frame whose project was deleted (a tombstone), `projectDeleted` and that project's name, read
 * from the project row.
 */
const FRAME_INDEX_FIELDS = {
  status: FrameStatusSchema,
  vote: VoteSchema.optional(),
  /** In «Обране», apart from the vote; absent = not (optional like `vote`, so hand-built frames compile). */
  favorite: z.boolean().optional(),
  comment: z.string().nullable().optional(),
  /**
   * The card whose version this frame is, when it is not its own card: absent = the frame's own `id` (read it with
   * `cardIdOf`). Not in the sidecar, so nothing is rewritten on disk when a card changes.
   */
  cardId: CardIdSchema.optional(),
  /**
   * Whether the frame is the main version of its card, the one the gallery shows and the user's marks sit on: absent = it
   * is (read it with `isMainFrame`); the index writes `false` only on a version that is not.
   */
  main: z.boolean().optional(),
  /**
   * How many rows of this frame's status its card holds, this one included, when more than one: absent = 1. Read per row, so
   * a card in the trash keeps its count.
   */
  versionCount: z.int().min(2).optional(),
  /**
   * When the frame entered the trash, epoch ms: the trash lists newest first by it. Present on a trashed frame only
   * (a restore clears it); not in the sidecar. A frame trashed with its card, in one act, shares one time.
   */
  trashedAt: z.int().nonnegative().optional(),
  /** The frame's project was deleted while the frame lay in the trash: `frames.restore` needs a `projectId`. */
  projectDeleted: z.literal(true).optional(),
  /** The deleted project's name (with `projectDeleted` only): «з видаленого проєкту <name>». */
  projectName: z.string().optional(),
  /** With `projectDeleted`: the project was sent to the trash, not buried, so `projects.undelete` brings it back whole. */
  projectTrashed: z.literal(true).optional(),
};

/**
 * A frame as the API returns it: the sidecar's content plus its status, the user's vote and his
 * comment, a union by `origin` (a payload without `origin` reads as generated). `vote` and
 * `comment` live in the index, not the sidecar; an absent `vote` means none and an absent `comment`
 * reads as `null` (they are optional only so that code building a `Frame` by hand keeps compiling).
 */
export const FrameSchema = z.discriminatedUnion('origin', [
  GeneratedSidecarSchema.omit({ sidecarVersion: true }).extend(FRAME_INDEX_FIELDS),
  ImportedSidecarSchema.omit({ sidecarVersion: true }).extend(FRAME_INDEX_FIELDS),
]);
/** A frame as the API returns it. */
export type Frame = z.infer<typeof FrameSchema>;
/** A frame the studio generated: it has a model, a prompt, a seed and the parameters. */
export type GeneratedFrame = Extract<Frame, { origin: 'generated' }>;
/** A picture the user brought (or a child of one): no model, prompt or seed. */
export type ImportedFrame = Extract<Frame, { origin: 'imported' }>;

/** The card a frame belongs to: its `cardId`, or its own id when none is set (every frame that is not a version of another). */
export const cardIdOf = (frame: Pick<Frame, 'id' | 'cardId'>): CardId => frame.cardId ?? frame.id;

/** Whether the frame is its card's main version; the one reader of an absent `main`. */
export const isMainFrame = (frame: Pick<Frame, 'main'>): boolean => frame.main !== false;

/** True for a frame the studio generated; narrows the generation fields (`prompt`, `seed`, `model`…). */
export const isGeneratedFrame = (frame: Frame): frame is GeneratedFrame =>
  frame.origin === 'generated';

/** True for an imported frame. */
export const isImportedFrame = (frame: Frame): frame is ImportedFrame =>
  frame.origin === 'imported';

/**
 * Input of `frames.import`: the files as bytes (multipart through oRPC), 1..20 of at most 200 MiB each, into a
 * project (the `main` thread unless `threadId` names one). `author` defaults to `user`.
 */
export const FramesImportInputSchema = z.strictObject({
  projectId: ProjectIdSchema,
  threadId: ThreadIdSchema.optional(),
  files: z.array(z.file().max(MAX_IMPORT_BYTES)).min(1).max(MAX_IMPORT_FILES),
  author: AuthorSchema.optional(),
});
/** Input of `frames.import`. */
export type FramesImportInput = z.infer<typeof FramesImportInputSchema>;

/**
 * What became of one file of a `frames.import` call, in input order: `added` (a new frame), `existing` (the
 * same bytes are already an active frame of the project; that frame) or `refused` (why). `name` is the file
 * name as sent.
 */
export const FrameImportItemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('added'), name: z.string(), frame: FrameSchema }),
  z.object({ kind: z.literal('existing'), name: z.string(), frame: FrameSchema }),
  z.object({ kind: z.literal('refused'), name: z.string(), reason: ImportRefusalReasonSchema }),
]);
/** What became of one file of a `frames.import` call. */
export type FrameImportItem = z.infer<typeof FrameImportItemSchema>;

/** Output of `frames.import`: the import turn (null when nothing was added) and one item per file. */
export const FramesImportResultSchema = z.object({
  turnId: TurnIdSchema.nullable(),
  items: z.array(FrameImportItemSchema),
});
/** Output of `frames.import`. */
export type FramesImportResult = z.infer<typeof FramesImportResultSchema>;

/** The most frames one `frames.vote` / `favorite` / `trash` / `restore` call changes. */
export const MAX_FRAMES_PER_CALL = 500;

/** Input of `frames.trash` and `frames.restore`: frames, and who acts (default `user`). */
export const FramesIdsInputSchema = z.strictObject({
  ids: z.array(FrameIdSchema).min(1).max(MAX_FRAMES_PER_CALL),
  author: AuthorSchema.optional(),
});
/** Input of `frames.trash` and `frames.restore`. */
export type FramesIdsInput = z.infer<typeof FramesIdsInputSchema>;

/**
 * Input of `frames.trash`: frames, and who acts (default `user`). A frame that is the main of a card takes the whole
 * card with it (every active version); `versionOnly: true` trashes that version alone, and the card's main passes to its base
 * when that is alive, else to its newest alive version (the last alive one goes as a card).
 */
export const FramesTrashInputSchema = FramesIdsInputSchema.extend({
  versionOnly: z.boolean().optional(),
});
/** Input of `frames.trash`. */
export type FramesTrashInput = z.infer<typeof FramesTrashInputSchema>;

/**
 * Input of `frames.move`: frames into another project, and who acts (default `user`). The frames
 * join the target's `main` thread.
 */
export const FramesMoveInputSchema = FramesIdsInputSchema.extend({ projectId: ProjectIdSchema });
/** Input of `frames.move`. */
export type FramesMoveInput = z.infer<typeof FramesMoveInputSchema>;

/**
 * Input of `frames.restore`: the trashed frames to bring back, and who acts (default `user`).
 * `projectId` restores them into that project instead of the one each came from (the old calls stay valid); it is
 * required when a frame's project was deleted (`projectDeleted`, `FramesRestoreRefused`).
 */
export const FramesRestoreInputSchema = FramesIdsInputSchema.extend({
  projectId: ProjectIdSchema.optional(),
});
/** Input of `frames.restore`. */
export type FramesRestoreInput = z.infer<typeof FramesRestoreInputSchema>;

/**
 * The typed `details` of the `CONFLICT` that `frames.move` and `frames.trash` answer, nothing moved, `ids` are the frames: `in-use`
 * while a queued or running job reads them (as a ref, init or mask, or as a post-processing source), `unsettled` while an earlier
 * move of theirs still waits to be put back (the next start settles it), `unreachable` for files on a drive that is not there,
 * `unreadable` for files on a drive that did not answer (it may well be there).
 */
export const FramesMoveRefusedSchema = z.object({
  reason: z.enum(['in-use', 'unsettled', 'unreachable', 'unreadable']),
  ids: z.array(FrameIdSchema).min(1),
});
/** The details of a refused `frames.move`. */
export type FramesMoveRefused = z.infer<typeof FramesMoveRefusedSchema>;

/**
 * The typed `details` of the `CONFLICT` that `frames.duplicate` answers, nothing copied, `ids` are the frames: `session` for a
 * sealed frame of the anonymous session (its copy would need a sealed path of its own), `unreachable` for a picture on a drive
 * that is not there, `unreadable` for one on a drive that did not answer (it may well be there).
 */
export const FramesDuplicateRefusedSchema = z.object({
  reason: z.enum(['unreachable', 'unreadable', 'session']),
  ids: z.array(FrameIdSchema).min(1),
});
/** The details of a refused `frames.duplicate`. */
export type FramesDuplicateRefused = z.infer<typeof FramesDuplicateRefusedSchema>;

/**
 * The new frame's rectangle in whole pixels of the picture (scaled by `scale` first), from the picture's top left corner: the unit of
 * `frames.crop`. It may reach past the picture's edges (a negative `left` or `top`, or past the right or bottom edge): what lies
 * outside the picture is a margin a model draws.
 */
export const FrameCropRectSchema = z.strictObject({
  left: z.int(),
  top: z.int(),
  width: z.int().positive(),
  height: z.int().positive(),
});
/** A rectangle of the new frame in whole pixels of the picture. */
export type FrameCropRect = z.infer<typeof FrameCropRectSchema>;

/** The bounds of the scale `frames.crop` applies to the picture before it takes the rectangle (1 keeps its own pixels). */
export const FRAME_CROP_SCALE = { min: 0.1, max: 8 } as const;

/**
 * Input of `frames.crop`: the frame, the rectangle of the new frame, the picture's scale under it (default 1), whether a picture
 * scaled past its own pixels is redrawn by the model instead of resampled, and who acts (default `user`).
 */
export const FramesCropInputSchema = z.strictObject({
  id: FrameIdSchema,
  rect: FrameCropRectSchema,
  scale: z.number().min(FRAME_CROP_SCALE.min).max(FRAME_CROP_SCALE.max).optional(),
  redraw: z.boolean().optional(),
  author: AuthorSchema.optional(),
});
/** Input of `frames.crop`. */
export type FramesCropInput = z.infer<typeof FramesCropInputSchema>;

/**
 * What `frames.crop` answers: the new frame made at once (a cut, or a resample), or the queued job that draws it (a margin to draw,
 * or a redraw), with the new frame's size and whether the model draws it scaled down because it passes the model's limits.
 */
export const FramesCropResultSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('frame'), frame: FrameSchema }),
  z.object({
    kind: z.literal('job'),
    jobId: JobIdSchema,
    size: z.object({ width: z.int().positive(), height: z.int().positive() }),
    scaled: z.boolean(),
  }),
]);
/** What `frames.crop` answers. */
export type FramesCropResult = z.infer<typeof FramesCropResultSchema>;

/**
 * The typed `details` of the `CONFLICT` that `frames.restore` without `projectId` answers when some frames' project was
 * deleted: nothing was restored, `ids` are those frames; name a project to restore them into.
 */
export const FramesRestoreRefusedSchema = z.object({
  reason: z.literal('source-gone'),
  ids: z.array(FrameIdSchema).min(1),
});
/** The details of a refused `frames.restore`. */
export type FramesRestoreRefused = z.infer<typeof FramesRestoreRefusedSchema>;

/** Input of `frames.vote`: put a `like` or a `dislike` on every frame in `ids`, or clear the vote (`null`). */
export const FramesVoteInputSchema = FramesIdsInputSchema.extend({ vote: VoteSchema.nullable() });
/** Input of `frames.vote`. */
export type FramesVoteInput = z.infer<typeof FramesVoteInputSchema>;

/** Input of `frames.favorite`: put every frame in `ids` in «Обране» (`favorite: true`) or take it out (`false`); the vote stays. */
export const FramesFavoriteInputSchema = FramesIdsInputSchema.extend({ favorite: z.boolean() });
/** Input of `frames.favorite`. */
export type FramesFavoriteInput = z.infer<typeof FramesFavoriteInputSchema>;

/**
 * Input of `frames.order`: put `frameIds` of one project at the start (`to: 'first'`) or the end
 * (`'last'`) of its gallery, or right before / after another frame of that project. The block keeps the order its frames
 * have now, whatever order the ids are listed in.
 */
export const FramesOrderInputSchema = z.union([
  z.strictObject({ frameIds: FramesIdsInputSchema.shape.ids, to: z.enum(['first', 'last']) }),
  z.strictObject({ frameIds: FramesIdsInputSchema.shape.ids, before: FrameIdSchema }),
  z.strictObject({ frameIds: FramesIdsInputSchema.shape.ids, after: FrameIdSchema }),
]);
/** Input of `frames.order`. */
export type FramesOrderInput = z.infer<typeof FramesOrderInputSchema>;

/** The most frames one `frames.arrange` names, and the largest project `by: 'time'` takes: its answer names them all, for the undo. */
export const MAX_ARRANGED_FRAMES = 20_000;

/**
 * Input of `frames.arrange`: sets the order of a project's frames as a whole, where `frames.order` moves a
 * block. `by: 'time'` gives the project back the time order (newest first, the order every other list has); `order` names
 * frames of the project, the user's own order of them as it was (a `was` the studio answered): they take, in this order, the
 * places the same frames hold now, so a frame added since stays where it is, and one no longer an active card of the project is skipped.
 */
export const FramesArrangeInputSchema = z.union([
  z.strictObject({ projectId: ProjectIdSchema, by: z.literal('time') }),
  z.strictObject({
    projectId: ProjectIdSchema,
    order: z.array(FrameIdSchema).min(1).max(MAX_ARRANGED_FRAMES),
  }),
]);
/** Input of `frames.arrange`. */
export type FramesArrangeInput = z.infer<typeof FramesArrangeInputSchema>;

/**
 * What `frames.arrange` answers: `was` is every frame the call named, in the order they stood in before (the first shown
 * first); empty when nothing changed. Sent back as `order`, it puts them where they were, a frame gone since leaving the others' order whole.
 */
export const FramesArrangedSchema = z.object({
  was: z.array(FrameIdSchema).max(MAX_ARRANGED_FRAMES),
});
/** What `frames.arrange` answers. */
export type FramesArranged = z.infer<typeof FramesArrangedSchema>;

/** Data of `frames.reordered`: the project whose frames changed places (refetch its frame and turn pages). */
export const FramesReorderedSchema = z.object({ projectId: ProjectIdSchema });
/** Data of a `frames.reordered` event. */
export type FramesReordered = z.infer<typeof FramesReorderedSchema>;

/**
 * Input of `frames.comment`: one frame's comment, and who writes it (default `user`). The text
 * is trimmed and at most 1000 characters; `null` or an empty text deletes the comment.
 */
export const FramesCommentInputSchema = z.strictObject({
  id: FrameIdSchema,
  comment: CommentSchema.nullable(),
  author: AuthorSchema.optional(),
});
/** Input of `frames.comment`. */
export type FramesCommentInput = z.infer<typeof FramesCommentInputSchema>;

/** Output of `frames.vote`, `favorite`, `trash`, `restore` and `move`: the frames as they are now, in request order. */
export const FramesChangedSchema = z.object({ items: z.array(FrameSchema) });
/** Output of `frames.vote`, `favorite`, `trash`, `restore` and `move`. */
export type FramesChanged = z.infer<typeof FramesChangedSchema>;

/**
 * Input of `frames.purge`: delete these trashed frames for good, or `{ all: true, workspaceId }` for every trashed
 * frame of every project of that workspace («Очистити кошик»; the trash of another workspace stays). Not undoable; the user's own action, so it is PC-only
 * (the active session's own frames excepted) and carries no author. The main of a card takes the rows that
 * were trashed with it; `versionOnly: true` deletes that row alone, and a session card's main passes on.
 * `active: true` is the user's window alone (Shift; `onart` and MCP never offer it, and an agent may not call `frames.purge`
 * at all): the active frames named go to the trash first, as `frames.trash` takes them with all its refusals, then the purge runs.
 * A file that is not there is gone only while its drive is: a frame whose drive is not there is `unreachable` (`CONFLICT`, nothing
 * deleted, `FramesPurgeRefused` details; `unreadable` for a drive that did not answer), and `all` leaves such frames in the trash. `forget: true` is the way out for a drive gone for
 * good: it ends the named frames' rows (a live frame's too) and their previews, and leaves their files where they are, so it takes
 * only frames whose drive is not there: one whose drive did not answer is `unreadable` (its files may be there), one whose earlier move
 * still waits on a drive that is there is `unsettled` (the next start puts its files back), any other on a drive that is there
 * `reachable`; all refuse the call whole.
 */
export const FramesPurgeInputSchema = z.union([
  z.strictObject({
    ids: z.array(FrameIdSchema).min(1).max(MAX_FRAMES_PER_CALL),
    versionOnly: z.boolean().optional(),
    active: z.literal(true).optional(),
    forget: z.literal(true).optional(),
  }),
  z.strictObject({ all: z.literal(true), workspaceId: WorkspaceIdSchema }),
]);
/** Input of `frames.purge`. */
export type FramesPurgeInput = z.infer<typeof FramesPurgeInputSchema>;

/**
 * Output of `frames.purge`: how many frames lost their files in this call (frames purged before count for nothing), and which
 * (`ids`: a main also takes the versions trashed with it, so they are not only the ones asked for). `unreachable` names the frames
 * an `all` call left in the trash because their drive is not there (absent when none); `forget` ends their rows. `unsettled` names
 * those it left because their move waits to be put back on a drive that is there (absent when none); `forget` refuses them.
 * `unreadable` names those it left because their drive did not answer (absent when none); `forget` refuses them too.
 */
export const FramesPurgedSchema = z.object({
  purged: z.int().nonnegative(),
  ids: z.array(FrameIdSchema),
  unreachable: z.array(FrameIdSchema).optional(),
  unsettled: z.array(FrameIdSchema).optional(),
  unreadable: z.array(FrameIdSchema).optional(),
});
/** Output of `frames.purge`. */
export type FramesPurged = z.infer<typeof FramesPurgedSchema>;

/**
 * The typed `details` of a refused `frames.purge`, nothing deleted: `not-trashed` (`INVALID_INPUT`, `ids` are the frames to restore
 * or trash first), `unreachable` (`CONFLICT`, `ids` are the frames whose drive is not there), `unsettled` (`CONFLICT`, `ids` wait for a
 * move to be put back on a drive that is there), `unreadable` (`CONFLICT`, `ids` are on a drive that did not answer) and `reachable` (`CONFLICT`, a `forget` of frames on a drive that is there).
 */
export const FramesPurgeRefusedSchema = z.object({
  reason: z.enum(['not-trashed', 'unreachable', 'unreadable', 'unsettled', 'reachable']),
  ids: z.array(FrameIdSchema).min(1),
});
/** The details of a refused `frames.purge`. */
export type FramesPurgeRefused = z.infer<typeof FramesPurgeRefusedSchema>;

/** Input of `frames.versions`: any frame of the card, whichever version it is. */
export const FramesVersionsInputSchema = z.strictObject({ id: FrameIdSchema });
/** Input of `frames.versions`. */
export type FramesVersionsInput = z.infer<typeof FramesVersionsInputSchema>;

/**
 * Output of `frames.versions`: the card of the frame asked for and every row of it, oldest first, trashed and
 * purged ones too (a deleted version is the history's stub). Each row reads as `frames.get` reads it: `main` tells which one the
 * gallery shows.
 */
export const FrameVersionsSchema = z.object({
  cardId: CardIdSchema,
  items: z.array(FrameSchema),
});
/** Output of `frames.versions`. */
export type FrameVersions = z.infer<typeof FrameVersionsSchema>;

/**
 * Input of `frames.setMain`: make this active version the main one of its card, and who acts (default `user`).
 * An agent cannot take the main of a card whose current main is the user's (`CONFLICT`, `details.reason: 'user-card'`).
 */
export const FramesSetMainInputSchema = z.strictObject({
  id: FrameIdSchema,
  author: AuthorSchema.optional(),
});
/** Input of `frames.setMain`. */
export type FramesSetMainInput = z.infer<typeof FramesSetMainInputSchema>;

/**
 * Input of `frames.detach`: the version to release into a card of its own, and who acts (default `user`). An agent cannot release
 * a version of a card that holds a row of the user's (`CONFLICT`, `details.reason: 'user-card'`).
 */
export const FramesDetachInputSchema = FramesSetMainInputSchema;
/** Input of `frames.detach`. */
export type FramesDetachInput = z.infer<typeof FramesDetachInputSchema>;

/**
 * Data of `frame.mainChanged`: the main of a card passed to another version by `frames.setMain` (a new version that
 * becomes main arrives as `frame.created`). `main` is the new main as it is now, with the marks it took; `previousId` the version
 * that held the place until now.
 */
export const FrameMainChangedSchema = z.object({
  cardId: CardIdSchema,
  projectId: ProjectIdSchema,
  main: FrameSchema,
  previousId: FrameIdSchema,
});
/** Data of a `frame.mainChanged` event. */
export type FrameMainChanged = z.infer<typeof FrameMainChangedSchema>;

/**
 * Data of `frame.updated`: the frames whose vote, favourite mark, comment or status changed. `frames` carries them as the studio reads
 * them after the change, so a listener patches its rows in place; an event without it (a move, a purge) names the ids only and a
 * listener reads again.
 */
export const FramesUpdatedSchema = z.object({
  ids: z.array(FrameIdSchema).min(1),
  frames: z.array(FrameSchema).min(1).optional(),
});
/** Data of a `frame.updated` event. */
export type FramesUpdated = z.infer<typeof FramesUpdatedSchema>;
