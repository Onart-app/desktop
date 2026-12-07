import { z } from 'zod';

import { AssetIdSchema, ProjectIdSchema, Sha256Schema, TimestampSchema } from './ids.ts';
import { PathPairSchema, WindowsAbsolutePathSchema } from './paths.ts';

/** The image formats the studio reads: refs, init images and imported pictures (it measures their pixels). */
export const ASSET_FORMATS = ['png', 'jpeg', 'webp'] as const;

/** One of the formats the studio reads. */
export type AssetFormat = (typeof ASSET_FORMATS)[number];

/**
 * An imported image: a ref or init file copied into the project's
 * `.onart/refs/` folder under its content hash, so the same bytes are stored once per project.
 */
export const AssetSchema = z.object({
  id: AssetIdSchema,
  projectId: ProjectIdSchema,
  sha256: Sha256Schema,
  /** The file name it was imported from, for humans. */
  name: z.string().min(1),
  format: z.enum(ASSET_FORMATS),
  width: z.int().positive(),
  height: z.int().positive(),
  /** The stored copy: `<root>\.onart\refs\<sha256>.<ext>`. */
  path: PathPairSchema,
  createdAt: TimestampSchema,
});
/** An imported image. */
export type Asset = z.infer<typeof AssetSchema>;

/** Input of `assets.import`: the file is a Windows path (the CLI translates WSL paths first). */
export const AssetImportInputSchema = z.strictObject({
  projectId: ProjectIdSchema,
  path: WindowsAbsolutePathSchema,
});
/** Input of `assets.import`. */
export type AssetImportInput = z.infer<typeof AssetImportInputSchema>;

/** The most bytes one uploaded file may have (`frames.import`, `assets.upload`): 200 MiB. */
export const MAX_IMPORT_BYTES = 200 * 1024 * 1024;

/** The most files one `frames.import` call takes. */
export const MAX_IMPORT_FILES = 20;

/** The most bytes one `frames.import` / `assets.upload` request carries: one file of the most (`MAX_IMPORT_BYTES`) fits one call. The server's body limit sits `IMPORT_BODY_SLACK_BYTES` above it. */
export const MAX_CALL_BYTES = MAX_IMPORT_BYTES;

/** What a request's multipart framing and fields may add to the files' bytes: the server's body limit is `MAX_CALL_BYTES` plus this. */
export const IMPORT_BODY_SLACK_BYTES = 4 * 1024 * 1024;

/**
 * Splits files into calls of at most 20 files and 200 MiB each, in order; a single file is never split (and a
 * file alone over the byte cap still makes its own call: a file over 200 MiB is refused before it is sent).
 * The SPA's imports and `onart import` pack the same way.
 */
export function packCalls<T extends { readonly size: number }>(files: readonly T[]): T[][] {
  const calls: T[][] = [];
  let current: T[] = [];
  let bytes = 0;
  for (const file of files) {
    if (
      current.length > 0 &&
      (current.length >= MAX_IMPORT_FILES || bytes + file.size > MAX_CALL_BYTES)
    ) {
      calls.push(current);
      current = [];
      bytes = 0;
    }
    current.push(file);
    bytes += file.size;
  }
  if (current.length > 0) {
    calls.push(current);
  }
  return calls;
}

/**
 * Why the studio refused an uploaded file: `format` (not PNG, JPEG, WebP, TIFF, AVIF or GIF by its magic bytes, or an
 * animated picture, or the bytes disagree with their header), `too-large` (over 200 MiB or over the pixel
 * limit, or a request body over the server's limit) or `unreadable` (a broken file that does not decode).
 */
export const ImportRefusalReasonSchema = z.enum(['format', 'too-large', 'unreadable']);
/** Why an uploaded file was refused. */
export type ImportRefusalReason = z.infer<typeof ImportRefusalReasonSchema>;

/**
 * The typed `details` of the `INVALID_INPUT` that `assets.upload` answers for a refused file, and of a
 * request body over the server's limit (`reason: 'too-large'`).
 */
export const ImportRefusedSchema = z.object({ reason: ImportRefusalReasonSchema });
/** The details of a refused upload. */
export type ImportRefused = z.infer<typeof ImportRefusedSchema>;

/**
 * Input of `assets.upload`: one file as bytes (multipart through oRPC), stored as a ref in the project's
 * `.onart/refs/` like `assets.import` does for a path. Open to a phone guest: bytes, not a path of the PC.
 */
export const AssetUploadInputSchema = z.strictObject({
  projectId: ProjectIdSchema,
  file: z.file().max(MAX_IMPORT_BYTES),
});
/** Input of `assets.upload`. */
export type AssetUploadInput = z.infer<typeof AssetUploadInputSchema>;
