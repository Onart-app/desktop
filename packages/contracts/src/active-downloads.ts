import { z } from 'zod';

import { BytesSchema, DOWNLOAD_PROGRESS, DownloadErrorSchema } from './download.ts';
import { HelperIdSchema } from './helper-hub.ts';
import { HfRepoIdSchema } from './manifest-loras.ts';
import { ModelIdSchema } from './manifest.ts';
import { ModelVariantIdSchema } from './manifest-sources.ts';

/** What every active download carries: its catalog `name`, whether it waits or runs, and how far it is. */
const ACTIVE_FIELDS = {
  name: z.string().min(1),
  state: z.enum(['queued', 'downloading']),
  ...DOWNLOAD_PROGRESS,
} as const;

/** A file of the «Дифузія» catalog (or a post-processing model) as `models.download` names it: its model (`target`), role and variant. */
const MODEL_FILE_ID = {
  catalog: z.literal('models'),
  target: z.string().min(1),
  role: z.string().min(1),
  /** The variant of the role; absent for post-processing. */
  variant: ModelVariantIdSchema.optional(),
} as const;

/** The model's name as the studio's manifests give it (the label `models.list` shows for an installed one; a model still being downloaded is not in that list); absent for post-processing, which the SPA names itself. */
const MODEL_NAME = { modelName: z.string().min(1).optional() } as const;

/**
 * The name the file's catalog row shows (a Civitai LoRA's is its model's name, a helper model's its list name), which the row of a
 * download is named by; absent when the studio that queued the file did not say (an older one).
 */
const TITLE = { title: z.string().min(1).optional() } as const;

/** A Hugging Face file (a LoRA or a GGUF) as `loras.download` and `llm.download` name it: its repo and the path in it. */
const HUB_FILE_ID = {
  catalog: z.enum(['loras', 'llm']),
  repo: HfRepoIdSchema,
  path: z.string().min(1),
} as const;

/**
 * The adapter a LoRA file was queued for (`loras.download { model }`), so a stop or a failure can queue it again, and that model's name
 * (`modelName`) for the row that says «LoRA для …»; both absent for a GGUF file.
 */
const HUB_ADAPTER = { model: ModelIdSchema.optional(), ...MODEL_NAME } as const;

/** A file of the helper-model catalog as `helpers.download` names it: its row id (`<kind>:<path under the kind's folder>`). */
const HELPER_FILE_ID = { catalog: z.literal('helpers'), id: HelperIdSchema } as const;

/**
 * The finished parts of a split GGUF download (`<name>-00001-of-00003.gguf`), named by their repo and the path of the set's first part
 * (the file `llm.download` is given), with `set` to tell them from the `.part` of that first part.
 */
const SPLIT_SET_ID = { ...HUB_FILE_ID, catalog: z.literal('llm'), set: z.literal(true) } as const;

/** A file of the «Дифузія» catalog (or a post-processing model) that is queued or downloading: named as `models.download` names it. */
const ActiveModelFileSchema = z.object({ ...MODEL_FILE_ID, ...MODEL_NAME, ...ACTIVE_FIELDS });

/** A Hugging Face file (a LoRA or a GGUF) that is queued or downloading: named as `loras.download` and `llm.download` name it. */
const ActiveHubFileSchema = z.object({
  ...HUB_FILE_ID,
  ...HUB_ADAPTER,
  ...TITLE,
  ...ACTIVE_FIELDS,
});

/** A helper-model file (an upscaler, a cut-out, a decoder) that is queued or downloading: named as `helpers.download` names it. */
const ActiveHelperFileSchema = z.object({ ...HELPER_FILE_ID, ...TITLE, ...ACTIVE_FIELDS });

/**
 * One file the studio holds on its download chain right now: its identity as the matching `*.download` event names it
 * (so the SPA joins the two) and its progress at the moment of the answer.
 */
export const ActiveDownloadSchema = z.union([
  ActiveModelFileSchema,
  ActiveHubFileSchema,
  ActiveHelperFileSchema,
]);
/** One file queued or downloading. */
export type ActiveDownload = z.infer<typeof ActiveDownloadSchema>;

/**
 * Output of `models.downloads`: every queued or running download of the four queues (`models`, `loras`, `llm`, `helpers`), each queue in
 * the order its files were queued. The chain runs one file at a time, so at most one is `downloading`.
 */
export const ActiveDownloadsSchema = z.object({ downloads: z.array(ActiveDownloadSchema) });
/** Output of `models.downloads`. */
export type ActiveDownloads = z.infer<typeof ActiveDownloadsSchema>;

/**
 * Names one file of the download chain, with nothing else: the input of `models.dismissFailed` and `models.deleteLeftover`. A
 * model's file is its `target`, `role` and `variant`; a LoRA or a GGUF is its `repo` and `path`; a helper model is its row `id`; the finished parts of a split GGUF set are
 * its `repo` and the `path` of its first part with `set`. Never a path of the PC.
 */
export const DownloadFileRefSchema = z.union([
  z.strictObject(MODEL_FILE_ID),
  z.strictObject(HUB_FILE_ID),
  z.strictObject(HELPER_FILE_ID),
  z.strictObject(SPLIT_SET_ID),
]);
/** One file of the download chain, by its identity. */
export type DownloadFileRef = z.infer<typeof DownloadFileRefSchema>;

/**
 * The one key of a file across the four queues, the same whether it came from a list or an event: its catalog and identity joined
 * by a NUL. A model's file has no `variant` when it is a post-processing model's.
 */
export const downloadFileKey = (file: DownloadFileRef): string => {
  if (file.catalog === 'models') {
    return `models\u0000${file.target}\u0000${file.role}\u0000${file.variant ?? ''}`;
  }
  if (file.catalog === 'helpers') {
    return `helpers\u0000${file.id}`;
  }
  const key = `${file.catalog}\u0000${file.repo}\u0000${file.path}`;
  return 'set' in file ? `${key}\u0000set` : key;
};

/** How far a file that stopped short got: its catalog `name` and the bytes on disk. */
const STOPPED_FIELDS = { name: z.string().min(1), received: BytesSchema } as const;

/** What a failed file adds: its full size and why it failed. */
const FAILED_FIELDS = {
  ...STOPPED_FIELDS,
  total: BytesSchema,
  error: DownloadErrorSchema,
} as const;

/** A model file whose download failed. */
const FailedModelFileSchema = z.object({ ...MODEL_FILE_ID, ...MODEL_NAME, ...FAILED_FIELDS });

/** A Hugging Face file whose download failed; a LoRA carries the adapter it was queued for, so it can be queued again. */
const FailedHubFileSchema = z.object({
  ...HUB_FILE_ID,
  ...HUB_ADAPTER,
  ...TITLE,
  ...FAILED_FIELDS,
});

/** A helper-model file whose download failed. */
const FailedHelperFileSchema = z.object({ ...HELPER_FILE_ID, ...TITLE, ...FAILED_FIELDS });

/**
 * A file whose download failed and has not been tried again or dismissed: its identity, how far it got and why it failed
 * (`error.reason` is the downloader's slug, `error.message` one line). The studio keeps the newest ones (a bounded list, gone when
 * the studio stops); queueing the file again or `models.dismissFailed` ends its row.
 */
export const FailedDownloadSchema = z.union([
  FailedModelFileSchema,
  FailedHubFileSchema,
  FailedHelperFileSchema,
]);
/** One failed download. */
export type FailedDownload = z.infer<typeof FailedDownloadSchema>;

/** A model file whose `.part` lies on disk with no download running. */
const LeftoverModelFileSchema = z.object({
  ...MODEL_FILE_ID,
  ...MODEL_NAME,
  ...STOPPED_FIELDS,
  total: BytesSchema,
});

/** A Hugging Face file whose `.part` lies on disk with no download running; its full size is not known until its repo is read again. */
const LeftoverHubFileSchema = z.object({
  ...HUB_FILE_ID,
  ...HUB_ADAPTER,
  ...TITLE,
  ...STOPPED_FIELDS,
});

/** A helper-model file whose `.part` lies on disk with no download running; the studio proves it its own before it lists it. */
const LeftoverHelperFileSchema = z.object({ ...HELPER_FILE_ID, ...TITLE, ...STOPPED_FIELDS });

/**
 * The finished parts of a split GGUF download that never became a model: `parts` of the set's `of` parts lie on disk (`received` bytes, `name`
 * is the set's file name without its part number), the studio's own download wrote them, and no part of the set is queued or downloading.
 */
const LeftoverSplitSetSchema = z.object({
  ...SPLIT_SET_ID,
  ...TITLE,
  ...STOPPED_FIELDS,
  parts: z.int().min(1),
  of: z.int().min(2),
});

/**
 * The `.part` of a download that stopped (a cancel, the studio closing, a failure dismissed) and was never finished: the file it was
 * for and the bytes it holds (`received`), the size to come for a model's file (`total`). A LoRA carries `model` while the studio
 * remembers the adapter it was queued for; without it the file cannot be queued again from here, only deleted. The finished parts of a split GGUF set
 * that never became a model are one leftover of their own (the set's row goes before the plain file's, which would read it without its `parts`).
 */
export const DownloadLeftoverSchema = z.union([
  LeftoverModelFileSchema,
  LeftoverSplitSetSchema,
  LeftoverHubFileSchema,
  LeftoverHelperFileSchema,
]);
/** One leftover `.part`. */
export type DownloadLeftover = z.infer<typeof DownloadLeftoverSchema>;

/**
 * Output of `models.endedDownloads`: the downloads that ended without their file. `failed` are the studio's kept failures, oldest
 * first; `leftovers` are the `.part` files on disk that no queue is working on and no failure explains, in the order of the catalogs.
 */
export const EndedDownloadsSchema = z.object({
  failed: z.array(FailedDownloadSchema),
  leftovers: z.array(DownloadLeftoverSchema),
});
/** Output of `models.endedDownloads`. */
export type EndedDownloads = z.infer<typeof EndedDownloadsSchema>;

/** Output of `models.dismissFailed`: whether the studio held that failure. */
export const FailedDismissedSchema = z.object({ dismissed: z.boolean() });
/** Output of `models.dismissFailed`. */
export type FailedDismissed = z.infer<typeof FailedDismissedSchema>;

/** Output of `models.deleteLeftover`: the bytes the `.part` held. */
export const LeftoverDeletedSchema = z.object({ freedBytes: BytesSchema });
/** Output of `models.deleteLeftover`. */
export type LeftoverDeleted = z.infer<typeof LeftoverDeletedSchema>;
