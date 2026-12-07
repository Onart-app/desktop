import { z } from 'zod';

import { BytesSchema } from './download.ts';
import { WorkspaceIdSchema } from './ids.ts';
import { PathPairSchema, WindowsAbsolutePathSchema } from './paths.ts';
import { FolderPathSchema } from './settings.ts';

/**
 * The two files that move a studio to another PC: the settings with the saved libraries, and a gallery with its pictures. Each is
 * a zip whose first entry is `manifest.json` ({@link TransferManifestSchema}); the version says how the rest is laid out.
 */
export const TRANSFER_FORMATS = ['onart-settings', 'onart-gallery'] as const;
/** Which of the two files. */
export type TransferFormat = (typeof TRANSFER_FORMATS)[number];

/** The layout version this studio writes and the highest it reads: a file of a newer one is refused, never half read. */
export const TRANSFER_VERSION = 1;

/** The extension both files carry: they are plain zips, so any archive tool opens them. */
export const TRANSFER_EXTENSION = '.zip';

/** What both manifests say about where and when the file was made. */
const made = {
  version: z.int().positive(),
  /** ISO time of the export. */
  createdAt: z.string().min(1),
  /** The app version that wrote it. */
  app: z.string().min(1),
  /** The name of the PC it was made on (shown on import). */
  pc: z.string(),
};

/** One workspace a gallery file holds or the studio offers to export: its look and what it weighs. */
export const TransferWorkspaceSchema = z.object({
  id: WorkspaceIdSchema,
  name: z.string().min(1),
  icon: z.string().nullable(),
  color: z.string().nullable(),
  /** Its frames (the trash left out). */
  frames: z.int().nonnegative(),
  /** The bytes of their pictures, sidecars and references. */
  bytes: BytesSchema,
});
/** One workspace a gallery file holds or the studio offers to export. */
export type TransferWorkspace = z.infer<typeof TransferWorkspaceSchema>;

/** `manifest.json` of either file. */
export const TransferManifestSchema = z.discriminatedUnion('format', [
  z.object({
    format: z.literal('onart-settings'),
    ...made,
    /** Whether the file carries the keys of the sources, the cloud and the assistant's server. */
    secrets: z.boolean(),
    /** The settings sections it carries. */
    sections: z.array(z.string().min(1)),
    /** How many items of each saved library it carries. */
    libraries: z.record(z.string().min(1), z.int().nonnegative()),
  }),
  z.object({
    format: z.literal('onart-gallery'),
    ...made,
    workspaces: z.array(TransferWorkspaceSchema),
    frames: z.int().nonnegative(),
    bytes: BytesSchema,
  }),
]);
/** `manifest.json` of either file. */
export type TransferManifest = z.infer<typeof TransferManifestSchema>;

/** Input of `transfer.exportSettings`: whether the keys go too (off unless ticked), and the folder the file is written to. */
export const TransferSettingsExportInputSchema = z.strictObject({
  secrets: z.boolean().default(false),
  /** Where the file goes; the PC's Downloads folder when absent. */
  folder: FolderPathSchema.optional(),
});
/** Input of `transfer.exportSettings` (input side). */
export type TransferSettingsExportInput = z.input<typeof TransferSettingsExportInputSchema>;

/** A file an export wrote: where and how big. A file of that name already there is never replaced: the new one takes a number. */
export const TransferWrittenSchema = z.object({
  file: PathPairSchema,
  bytes: BytesSchema,
});
/** A file an export wrote. */
export type TransferWritten = z.infer<typeof TransferWrittenSchema>;

/** Input of the acts that read a file of the PC: its path. */
export const TransferFileInputSchema = z.strictObject({ file: WindowsAbsolutePathSchema });
/** Input of the acts that read a file of the PC. */
export type TransferFileInput = z.infer<typeof TransferFileInputSchema>;

/** One saved library a settings file carries: how many items, and how many of them this studio lacks (only those are added). */
export const TransferLibraryCountSchema = z.object({
  library: z.string().min(1),
  inFile: z.int().nonnegative(),
  added: z.int().nonnegative(),
});

/**
 * What a settings import would do, asked before it is confirmed: the sections whose value would change, the sections this PC keeps
 * as they are (its folders, its network, its keys unless the file carries them), and the library items it would add.
 */
export const TransferSettingsPreviewSchema = z.object({
  manifest: TransferManifestSchema,
  changes: z.array(z.string().min(1)),
  kept: z.array(z.string().min(1)),
  libraries: z.array(TransferLibraryCountSchema),
});
/** What a settings import would do. */
export type TransferSettingsPreview = z.infer<typeof TransferSettingsPreviewSchema>;

/** What a settings import did: the sections it replaced and the library items it added. */
export const TransferSettingsImportedSchema = z.object({
  changes: z.array(z.string().min(1)),
  libraries: z.array(TransferLibraryCountSchema),
});
/** What a settings import did. */
export type TransferSettingsImported = z.infer<typeof TransferSettingsImportedSchema>;

/** The workspaces the studio would export: every one of the user's, with its frames and bytes. */
export const TransferGalleryContentsSchema = z.object({
  workspaces: z.array(TransferWorkspaceSchema),
});
/** The workspaces the studio would export. */
export type TransferGalleryContents = z.infer<typeof TransferGalleryContentsSchema>;

/** Input of `transfer.exportGallery`: which workspaces (all when absent) and the folder the file is written to. */
export const TransferGalleryExportInputSchema = z.strictObject({
  workspaces: z.array(WorkspaceIdSchema).min(1).optional(),
  folder: FolderPathSchema.optional(),
});
/** Input of `transfer.exportGallery` (input side). */
export type TransferGalleryExportInput = z.input<typeof TransferGalleryExportInputSchema>;

/**
 * What a gallery import would do, asked before it starts: the file's workspaces, each saying whether this studio has one of that
 * name (the import makes a new one beside it, «Name 2»), and the room on the gallery's drive (`null` when it cannot be told).
 */
export const TransferGalleryPreviewSchema = z.object({
  manifest: TransferManifestSchema,
  workspaces: z.array(TransferWorkspaceSchema.extend({ nameTaken: z.boolean() })),
  drive: z.string().min(1),
  freeBytes: BytesSchema.nullable(),
});
/** What a gallery import would do. */
export type TransferGalleryPreview = z.infer<typeof TransferGalleryPreviewSchema>;

/** Input of `transfer.importGallery`: the file and which of its workspaces (all when absent). */
export const TransferGalleryImportInputSchema = z.strictObject({
  file: WindowsAbsolutePathSchema,
  workspaces: z.array(WorkspaceIdSchema).min(1).optional(),
});
/** Input of `transfer.importGallery`. */
export type TransferGalleryImportInput = z.infer<typeof TransferGalleryImportInputSchema>;

/** The two long acts: a gallery's export and its import. */
export const TRANSFER_ACTS = ['export', 'import'] as const;

/** Why a gallery's export or import failed: it was `cancelled`, the drive had no `room`, the file is not one of ours (`format`), or the `copy` failed. */
export const TRANSFER_CAUSES = ['cancelled', 'room', 'format', 'copy'] as const;
/** Why a gallery's export or import failed. */
export type TransferCause = (typeof TRANSFER_CAUSES)[number];

/**
 * Where the gallery's export or import stands: `idle` until one started after the studio did; `running` with the bytes done of
 * the total; `done` with the file, the frames and the workspaces it carried; `failed`, which left nothing behind (a cut export file
 * is removed, an import adds no row and removes every file it wrote).
 */
export const TransferStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('idle') }),
  z.object({
    state: z.literal('running'),
    act: z.enum(TRANSFER_ACTS),
    file: PathPairSchema,
    bytes: BytesSchema,
    bytesDone: BytesSchema,
  }),
  z.object({
    state: z.literal('done'),
    act: z.enum(TRANSFER_ACTS),
    file: PathPairSchema,
    bytes: BytesSchema,
    frames: z.int().nonnegative(),
    workspaces: z.int().nonnegative(),
    /** The frames an export left out because a file of theirs is missing; always 0 for an import. */
    skipped: z.int().nonnegative(),
  }),
  z.object({
    state: z.literal('failed'),
    act: z.enum(TRANSFER_ACTS),
    file: PathPairSchema,
    /** One human English line; the SPA words `cause` itself. */
    reason: z.string().min(1),
    cause: z.enum(TRANSFER_CAUSES),
  }),
]);
/** Where the gallery's export or import stands. */
export type TransferStatus = z.infer<typeof TransferStatusSchema>;
