import { z } from 'zod';

import { FileBytesSchema } from './download.ts';
import { Sha256Schema } from './ids.ts';

/** `https://huggingface.co/<owner>/<repo>/resolve/<40-hex commit>/<path>`: immutable by commit. */
const HF_PINNED = /^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}\/[^?#\s]+$/;
/** `https://civitai.com/api/download/models/<version id>`: the primary file of one Civitai version (the sha256 still guards it). */
const CIVITAI_DOWNLOAD = /^https:\/\/civitai\.com\/api\/download\/models\/\d+$/;
/** `https://github.com/<owner>/<repo>/releases/download/<tag>/<file>`: a release asset, by tag. */
const GITHUB_RELEASE =
  /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases\/download\/[\w.+-]+\/[\w.+-]+$/;

/** `https://github.com/<owner>/<repo>/raw/<40-hex commit>/<path>`: a file of a repository, immutable by commit. */
const GITHUB_RAW_PINNED =
  /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/raw\/[0-9a-f]{40}(?:\/(?!\.{1,2}(?:\/|$))[\w.+-]+)+$/;

/** A relative folder (`diffusion_models`, `.transparent-background`): no `.` / `..` segment, no drive. */
const FOLDER = /^(?!\.{1,2}(?:\/|$))[\w.-]+(?:\/(?!\.{1,2}(?:\/|$))[\w.-]+)*$/;

/** A URL pinned to a revision: Hugging Face or GitHub at a 40-hex commit, a GitHub release asset, or one Civitai version's file. */
const PinnedUrlSchema = z
  .url({ protocol: /^https$/ })
  .refine(
    (url) =>
      HF_PINNED.test(url) ||
      GITHUB_RAW_PINNED.test(url) ||
      GITHUB_RELEASE.test(url) ||
      CIVITAI_DOWNLOAD.test(url),
    {
      message:
        'Pin the URL: https://huggingface.co/<owner>/<repo>/resolve/<40-hex commit>/<path>, https://github.com/<owner>/<repo>/raw/<40-hex commit>/<path> or a GitHub releases/download/<tag>/ asset or https://civitai.com/api/download/models/<version id>',
    },
  );

/**
 * Where one model file comes from: a URL pinned to a revision, the exact size and the
 * sha256 the downloader checks, and the folder the file belongs in, relative to the root its consumer reads
 * (a ComfyUI model root, for `diffusion_models`, `upscale_models` or `background_removal`). The URL
 * is Hugging Face or GitHub at a 40-hex commit (`/resolve/<commit>/…`, `/raw/<commit>/…`) or a GitHub release asset
 * (`/releases/download/<tag>/…`; the sha256 still guards it) or one Civitai version's file (`/api/download/models/<version id>`). A branch URL (`/resolve/main/`)
 * moves under our feet, so it is refused.
 */
export const ModelSourceSchema = z.strictObject({
  url: PinnedUrlSchema,
  /** The file size in bytes; the downloader and the catalog compare it. */
  bytes: FileBytesSchema,
  sha256: Sha256Schema,
  /** The folder relative to the root its consumer reads (`diffusion_models`, `upscale_models`, `background_removal`). */
  folder: z.string().regex(FOLDER),
});
/** Where one model file comes from. */
export type ModelSource = z.infer<typeof ModelSourceSchema>;

/**
 * A variant id (a quant such as `int8_convrot`): a slug that goes into the settings, the job and the sidecar,
 * so it is stable. A role's variants are told apart by it.
 */
export const ModelVariantIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,31}$/);
/** A variant id. */
export type ModelVariantId = z.infer<typeof ModelVariantIdSchema>;

/**
 * One file a role can load by download: a quant of the diffusion model or the text encoder. The file name is the URL's
 * last segment ({@link variantFileName}), so there is no `file` field. No file is marked «not verified» (whether a
 * model runs is the memory estimate, not a hand check); `cpu` (text encoder only) says the file is known to load on the
 * processor, which is what the studio's GPU / CPU switch needs.
 */
export const UrlVariantSchema = z.strictObject({
  id: ModelVariantIdSchema,
  /** Shown as it is in the UI (`INT8`); at most 12 characters. */
  label: z.string().min(1).max(12),
  url: PinnedUrlSchema,
  /** The file size in bytes; the downloader and the catalog compare it. */
  bytes: FileBytesSchema,
  /** The content hash: the downloader checks it, and the frame key hashes it. */
  sha256: Sha256Schema,
  /**
   * Who made the file. A `community` file is never a role's default (the manifest refuses it); «Завантажити все»
   * fetches only the chosen files, so it takes a community variant only once the user has chosen it.
   */
  origin: z.enum(['official', 'community']),
  /**
   * The lowest NVIDIA compute capability (8.6, 10) of a card that runs the file: 10 for the 4-bit float formats, which need
   * Blackwell. Absent: any card. The variant pick leaves a file out for a card below it.
   */
  minComputeCap: z.number().positive().optional(),
  cpu: z.literal(true).optional(),
});
/** A variant that is a pinned URL: what a download fetches. */
export type UrlVariant = z.infer<typeof UrlVariantSchema>;

/**
 * The variant id of a file the user placed in a model folder: the only variant of its role, and the word the job's
 * `files[role]` carries for it.
 */
export const LOCAL_VARIANT_ID = 'local';

/** A file name as the engine's choice list gives it: relative to its folder, `\` between segments, no `..`, no drive, no leading separator. */
const LocalFileNameSchema = z
  .string()
  .min(1)
  .max(240)
  .refine(
    (name) =>
      !/^[\\/]|[:/]/.test(name) && name.split('\\').every((part) => part !== '' && part !== '..'),
    { message: 'Expected a name relative to the folder, `\\` between segments, no `..`' },
  );

/**
 * A file with no URL: a model file the user dropped in `checkpoints`, `diffusion_models` or `unet`. It has no download,
 * so no URL; `file` is the name the engine lists, `sha256` the content hash the frame key reads, as a downloaded one's.
 */
export const LocalVariantSchema = z.strictObject({
  id: z.literal(LOCAL_VARIANT_ID),
  /** Shown as it is in the UI; at most 12 characters. */
  label: z.string().min(1).max(12),
  file: LocalFileNameSchema,
  bytes: FileBytesSchema,
  sha256: Sha256Schema,
  origin: z.literal('local'),
  /** Never set: declared so a reader of a variant's `cpu` and `minComputeCap` needs no branch (a file of his own is any card's, and runs where the engine puts it). */
  minComputeCap: z.undefined().optional(),
  cpu: z.undefined().optional(),
});
/** A file of the user's own, found in a model folder. */
export type LocalVariant = z.infer<typeof LocalVariantSchema>;

/** One file a role can load: a pinned URL, or a file of the user's own. */
export const ModelVariantSchema = z.discriminatedUnion('origin', [
  UrlVariantSchema,
  LocalVariantSchema,
]);
/** One file a role can load. */
export type ModelVariant = z.infer<typeof ModelVariantSchema>;

/** Whether a variant is a pinned URL (the downloader's kind), not a file of the user's own. */
export const isUrlVariant = (variant: ModelVariant): variant is UrlVariant =>
  variant.origin !== 'local';

/**
 * The files of one manifest role (`diffusion`, `textEncoder`, `vae`): the folder they live in, the variant the
 * studio uses unless the user picks another, and the variants (the manifest's order is the menu's). A role with
 * one file has one variant.
 */
export const ModelRoleSourcesSchema = z.strictObject({
  /** The folder relative to the root its consumer reads, shared by every variant. */
  folder: z.string().regex(FOLDER),
  /** The id of the variant used when nothing else is chosen. */
  default: ModelVariantIdSchema,
  variants: z.array(ModelVariantSchema).min(1),
});
/** The files of one manifest role. */
export type ModelRoleSources = z.infer<typeof ModelRoleSourcesSchema>;

/**
 * The files a job loads, by role: the variant id and the sha256 of its file. Core fills it at submit from
 * the manifest and the user's choice; the frame key hashes the sha256s, the sidecar records both.
 */
export const ResolvedFilesSchema = z.record(
  z.string().min(1),
  z.object({ variant: z.string().min(1), sha256: Sha256Schema }),
);
/** The files a job loads, by role. */
export type ResolvedFiles = z.infer<typeof ResolvedFilesSchema>;

/**
 * The file name the downloader saves a source as: its own `file` when it names one (a Civitai download, whose URL ends in a version id), else the
 * name its URL ends in. Throws on a non-URL; a bad percent-encoding stays raw.
 */
export function sourceFileName(source: {
  readonly url: string;
  readonly file?: string | undefined;
}): string {
  if (source.file !== undefined) {
    return source.file;
  }
  const path = new URL(source.url).pathname;
  const segment = path.slice(path.lastIndexOf('/') + 1);
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment; // bad percent-encoding: keep it raw
  }
}

/** The file name of a variant: what the downloader saves it as and the graph loads; a local file's is its own `file`. */
export function variantFileName(
  variant: { readonly url: string } | { readonly file: string },
): string {
  return 'file' in variant ? variant.file : sourceFileName(variant);
}

/** A variant as the downloader's {@link ModelSource}: the role's folder filled in. Only a URL variant has a source. */
export function variantSource(
  role: Pick<ModelRoleSources, 'folder'>,
  variant: Pick<UrlVariant, 'url' | 'bytes' | 'sha256'>,
): ModelSource {
  return { url: variant.url, bytes: variant.bytes, sha256: variant.sha256, folder: role.folder };
}
