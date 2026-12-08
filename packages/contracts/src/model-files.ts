import { z } from 'zod';

import {
  DOWNLOAD_EVENT_FIELDS,
  DOWNLOAD_PROGRESS,
  DownloadRunSchema,
  FileBytesSchema,
} from './download.ts';
import { FitTierSchema } from './fit.ts';
import { LocalFolderSchema } from './local-model.ts';
import { ModelIdSchema } from './manifest.ts';
import { RoleKindSchema } from './manifest-catalog.ts';
import { ModelVariantIdSchema } from './manifest-sources.ts';

/** Why a file that was found does not count. */
const ModelFileDamageSchema = z.enum(['size', 'sha256', 'unreadable']);

/**
 * The state of one model file over the model roots: `missing`; `damaged` (a copy exists but its
 * size or sha256 is wrong, or it cannot be read; `root` / `readOnly` / `path` name the copy, a
 * read-only root is never written); `present` (whole in `root`, the first root that holds it).
 */
export const ModelFileStateSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('missing') }),
  z.object({
    state: z.literal('damaged'),
    reason: ModelFileDamageSchema,
    root: z.string().min(1),
    readOnly: z.boolean(),
    path: z.string().min(1),
  }),
  z.object({
    state: z.literal('present'),
    root: z.string().min(1),
    /** Not ours (Comfy Desktop's models): used where it is, never written. */
    readOnly: z.boolean(),
    path: z.string().min(1),
  }),
]);
/** The state of one model file. */
export type ModelFileState = z.infer<typeof ModelFileStateSchema>;

/**
 * Data of a `models.files` event: files of these «Дифузія» models were deleted or brought back, so every view of
 * `models.files` and the catalog reads again. Not a download's end: a delete never touches a running download's facts.
 */
export const ModelFilesChangedSchema = z.object({ models: z.array(z.string().min(1)) });
/** Data of a `models.files` event. */
export type ModelFilesChanged = z.infer<typeof ModelFilesChangedSchema>;

/** How far a file's download is, and how far the whole download of its model (`run`); `queued` waits for the files before it. */
const ModelFileDownloadSchema = z.object({
  state: z.enum(['queued', 'downloading']),
  ...DOWNLOAD_PROGRESS,
  run: DownloadRunSchema,
});
/** How far a file's download is. */
export type ModelFileDownload = z.infer<typeof ModelFileDownloadSchema>;

/**
 * What a file is among the variants of its role: the manifest's facts (`label`, `origin`,
 * `cpu`), whether it is the manifest's `default`, and whether it is the `chosen` one (`models.variants`, else the default).
 */
export const ModelFileVariantSchema = z.object({
  id: ModelVariantIdSchema,
  label: z.string().min(1),
  origin: z.enum(['official', 'community', 'local']),
  /** The file is known to load on the processor: the text encoder's GPU / CPU switch needs it. */
  cpu: z.boolean(),
  default: z.boolean(),
  chosen: z.boolean(),
  /**
   * How the model fits this PC with this variant swapped into the chosen set (the variant menu's mark, replacing
   * «більше за VRAM»). Absent for post-processing and from an older studio.
   */
  fit: FitTierSchema.optional(),
  /**
   * The file the studio itself would pick for this PC whatever the user stored (the variant pick with no stored pick): the model's file
   * list wears its crown. Absent from a studio that does not say.
   */
  recommended: z.boolean().optional(),
  /** This PC's card is below the file's `minComputeCap` (the 4-bit float formats need Blackwell): listed and marked, never picked by the studio. Absent: it runs here, or the card is unread. */
  unsupported: z.boolean().optional(),
});
/** What a file is among the variants of its role. */
export type ModelFileVariant = z.infer<typeof ModelFileVariantSchema>;

/**
 * One downloadable file of a model, as `models.files` lists it: a model lists every role × variant, so a
 * role with three quants has three entries with the same `role`; a post-processing model has one entry and no `variant`.
 */
export const ModelFileInfoSchema = z.object({
  /** The manifest's role (`diffusion`, `vae`, …); for post-processing, the procedure kind. */
  role: z.string().min(1),
  /** Which variant of the role this file is; absent for post-processing. */
  variant: ModelFileVariantSchema.optional(),
  /** The file name on disk. */
  name: z.string().min(1),
  /** The folder relative to a model root, `/` between segments. */
  folder: z.string().min(1),
  /** The size the pinned source promises. */
  bytes: FileBytesSchema,
  status: ModelFileStateSchema,
  /** Present while the studio downloads this file or has it queued. */
  download: ModelFileDownloadSchema.optional(),
  /**
   * The labels of the other installed models that need this very file (a shared encoder or VAE), so a delete names what it
   * breaks before it runs; absent when no other installed model needs it.
   */
  usedBy: z.array(z.string().min(1)).min(1).optional(),
});
/** One downloadable file of a model. */
export type ModelFileInfo = z.infer<typeof ModelFileInfoSchema>;

/** A model (or a post-processing model) and its files. */
export const ModelTargetFilesSchema = z.object({
  /** The model id, or the post-processing procedure kind (`upscale-2048`, `cutout`). */
  id: z.string().min(1),
  kind: z.enum(['model', 'postprocess']),
  files: z.array(ModelFileInfoSchema),
  /** The manifest's `catalog.roles` (the kind of a role whose name does not say), so the SPA can tell a model's own weights from a shared encoder (`holdsOwnWeights`); absent when the model names none. */
  roles: z.record(z.string().min(1), RoleKindSchema).optional(),
  /** True when every file is present; for a model, every chosen file (a variant nobody chose does not count). */
  complete: z.boolean(),
});
/** A model (or a post-processing model) and its files. */
export type ModelTargetFiles = z.infer<typeof ModelTargetFilesSchema>;

/** One file of one target: how `models.download` names a file. */
export const ModelFileRefSchema = z.strictObject({
  /** The target's `id`. */
  target: z.string().min(1),
  /** The file's `role`. */
  role: z.string().min(1),
  /** The variant of the role; absent = the chosen one (and the only file of a post-processing target). */
  variant: ModelVariantIdSchema.optional(),
});
/** One file of one target. */
export type ModelFileRef = z.infer<typeof ModelFileRefSchema>;

/**
 * Input of `models.download`: whole targets (every chosen file of each that is not present) or single
 * files (any variant, chosen or not). A file that is present or already queued is skipped, so the call is safe to repeat.
 */
export const ModelDownloadInputSchema = z.union([
  z.strictObject({ targets: z.array(z.string().min(1)).min(1) }),
  z.strictObject({ files: z.array(ModelFileRefSchema).min(1) }),
]);
/** Input of `models.download`. */
export type ModelDownloadInput = z.infer<typeof ModelDownloadInputSchema>;

/** A file queued or cancelled, with its name for display. */
const ModelFileQueuedSchema = ModelFileRefSchema.extend({ name: z.string().min(1) });
/** A file queued or cancelled. */
export type ModelFileQueued = z.infer<typeof ModelFileQueuedSchema>;

/** Output of `models.download`: the files that are queued now (this call's and those already waiting). */
export const ModelDownloadResultSchema = z.object({ queued: z.array(ModelFileQueuedSchema) });
/** Output of `models.download`. */
export type ModelDownloadResult = z.infer<typeof ModelDownloadResultSchema>;

/**
 * Input of `models.cancelDownload`: `target` is a model id (or a post-processing kind) whose queued and running files stop, and
 * nothing else; `file` stops that one file (its role and variant) and leaves the target's others; absent, every queued and running
 * download stops.
 */
export const ModelCancelInputSchema = z.union([
  z.strictObject({ target: z.string().min(1).optional() }),
  z.strictObject({ file: ModelFileRefSchema }),
]);
/** Input of `models.cancelDownload`. */
export type ModelCancelInput = z.infer<typeof ModelCancelInputSchema>;

/** Output of `models.cancelDownload`: the files that were queued or downloading. */
export const ModelCancelResultSchema = z.object({ cancelled: z.array(ModelFileQueuedSchema) });
/** Output of `models.cancelDownload`. */
export type ModelCancelResult = z.infer<typeof ModelCancelResultSchema>;

/**
 * Data of a `models.download` event: one file's progress (throttled to one per whole percent or
 * 500 ms) and its end (`downloaded`, `failed` with `error`, `cancelled`). `queued` is sent once
 * when a file joins the queue.
 */
export const ModelDownloadEventSchema = z.object({
  target: z.string().min(1),
  role: z.string().min(1),
  /** The variant of the role; absent for post-processing. */
  variant: ModelVariantIdSchema.optional(),
  ...DOWNLOAD_EVENT_FIELDS,
  /** How far the whole download of the model is, the one figure every surface says for it. */
  run: DownloadRunSchema,
});
/** Data of a `models.download` event. */
export type ModelDownloadEvent = z.infer<typeof ModelDownloadEventSchema>;

/**
 * Input of `models.files`: absent (or `models` absent) answers the «Встановлені» view (hand models, post-processing
 * and the catalog models with any file present or queued); `{ models }` answers the named models whatever their state, which is what a
 * catalog card reads. Optional as a whole, so an older client still calls `models.files` bare.
 */
export const ModelFilesInputSchema = z.strictObject({ models: z.array(ModelIdSchema).optional() });
/** Input of `models.files`. */
export type ModelFilesInput = z.infer<typeof ModelFilesInputSchema>;

/**
 * Input of `models.openFolder`: the model whose folder opens (`id`), or the folder a model file of the user's own is dropped into (`drop`:
 * `checkpoints` for a whole file, `diffusion_models` for a bare diffusion part), in the first writable model root, made when it is absent.
 */
export const ModelOpenFolderInputSchema = z.union([
  z.strictObject({ id: ModelIdSchema }),
  z.strictObject({ drop: LocalFolderSchema }),
]);
/** Input of `models.openFolder`. */
export type ModelOpenFolderInput = z.infer<typeof ModelOpenFolderInputSchema>;
