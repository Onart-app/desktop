import { z } from 'zod';

/** A byte count. */
export const BytesSchema = z.int().nonnegative();

/** The size of a file on disk: a byte count of at least one (a model or a download never holds an empty file). */
export const FileBytesSchema = BytesSchema.positive();

/** A whole percent, 0 to 100. */
const PercentSchema = z.int().min(0).max(100);

/**
 * How far a file's download is, in the fields every download shape carries: `received` bytes on
 * disk so far (a resumed download starts at the `.part`'s size), the file's `total`, and
 * `percent` = `received / total` as a whole percent.
 */
export const DOWNLOAD_PROGRESS = {
  received: BytesSchema,
  total: BytesSchema,
  percent: PercentSchema,
} as const;

/**
 * How far the whole download a file belongs to is, in the one figure every surface shows for it: the studio sums the bytes of
 * the owner's (a model's) files that were queued, are running or finished since its queue was last empty, so a file already on disk
 * is in no side of it, and `percent` is the studio's own. A surface says this figure and never adds files up.
 */
export const DownloadRunSchema = z.object(DOWNLOAD_PROGRESS);

/** Why a download failed: a `reason` slug (`low-disk`, `network`, …) and one human line. */
export const DownloadErrorSchema = z.object({
  reason: z.string().min(1),
  message: z.string().min(1),
});

/**
 * The fields every download event carries (`loras.download`, `llm.download`, `models.download`):
 * the catalog `name` the file will have, its `state` (`queued` is sent once when a file joins the
 * queue), the progress, and `error` when the state is `failed` (a `reason` slug and one human line).
 */
export const DOWNLOAD_EVENT_FIELDS = {
  name: z.string().min(1),
  state: z.enum(['queued', 'downloading', 'downloaded', 'failed', 'cancelled']),
  ...DOWNLOAD_PROGRESS,
  error: DownloadErrorSchema.optional(),
} as const;
