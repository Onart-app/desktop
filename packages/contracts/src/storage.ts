import { z } from 'zod';

import { ProjectIdSchema, TimestampSchema, WorkspaceIdSchema } from './ids.ts';

/**
 * What takes the user's disk, by kind (the «Дисковий простір» section, `storage.usage`): the image models, the LoRA, the language
 * models, the helper models, the engines (ComfyUI's homes and llama.cpp's builds), the projects, the caches and the trashes. The
 * model kinds spell the way the deletes do (`diffusion`, `lora`, `llm`, `helper`).
 */
export const STORAGE_KINDS = [
  'diffusion',
  'lora',
  'llm',
  'helper',
  'engine',
  'project',
  'cache',
  'trash',
] as const;
/** One kind of what takes the disk. */
export const StorageKindSchema = z.enum(STORAGE_KINDS);
/** One kind of what takes the disk. */
export type StorageKind = z.infer<typeof StorageKindSchema>;

/**
 * Whose a place is, which says how it may be freed: `studio` (the studio's own: its download root, engines, caches, the gallery:
 * the studio's own delete), `user` (a folder the user chose or filled: their hand-placed files go to the Recycle Bin, never a hard delete).
 */
export const StorageOwnerSchema = z.enum(['studio', 'user']);
/** Whose a place is. */
export type StorageOwner = z.infer<typeof StorageOwnerSchema>;

/**
 * How far a place's figure is: `counted` (the whole folder was walked), `counting` (the walk is not done: its bytes are what was
 * counted so far, or `null` before the first file; a walk that passed its time bound stays here), `missing` (nothing there to
 * read: the folder is not there or cannot be read; no figure).
 */
export const StoragePlaceStateSchema = z.enum(['counted', 'counting', 'missing']);
/** How far a place's figure is. */
export type StoragePlaceState = z.infer<typeof StoragePlaceStateSchema>;

/**
 * One folder that takes disk, measured on disk (the bytes of its files, never a declared size) with the time it was measured. A
 * place that is being counted again keeps its last figure and time until the new one lands.
 */
export const StoragePlaceSchema = z.object({
  /** The place's identity: stable between counts (kind and folder). */
  key: z.string().min(1),
  kind: StorageKindSchema,
  /** What the place is called: a folder's name, a project's name. */
  label: z.string().min(1),
  /** What the place sits under: a models root, a workspace's name; absent when it sits under nothing. */
  group: z.string().optional(),
  /** Where it lives. */
  path: z.string().min(1),
  /** The drive it lives on (`E:`, `\\server\share`); empty when the path names none. */
  drive: z.string(),
  /** Only read, never changed (Comfy Desktop's folders, a root marked read-only): nothing is deleted, moved or written there. */
  readOnly: z.boolean(),
  owner: StorageOwnerSchema,
  /** The bytes of the files counted so far; `null` before the first one is counted, and for a folder with no figure. */
  bytes: z.int().nonnegative().nullable(),
  /** How many files they are; `null` as {@link StoragePlaceSchema}'s `bytes`. */
  files: z.int().nonnegative().nullable(),
  state: StoragePlaceStateSchema,
  /** When the figure was measured; `null` before the first count ended. */
  measuredAt: TimestampSchema.nullable(),
  /** What the place holds as rows: a project's frames, a trash's trashed frames. Counted in the index, not on disk. */
  items: z.int().nonnegative().optional(),
  /** A trash's oldest trashed frame, when it entered the trash. */
  oldestAt: TimestampSchema.optional(),
  /** A project's workspace and the project itself. */
  workspaceId: WorkspaceIdSchema.optional(),
  projectId: ProjectIdSchema.optional(),
});
/** One folder that takes disk. */
export type StoragePlace = z.infer<typeof StoragePlaceSchema>;

/**
 * What a kind takes: `bytes` in the places the studio and the user own, `readOnlyBytes` in read-only ones (read, never touched; not
 * Onart's). `counting` when a place of the kind is not counted to its end.
 */
export const StorageKindTotalSchema = z.object({
  kind: StorageKindSchema,
  bytes: z.int().nonnegative(),
  readOnlyBytes: z.int().nonnegative(),
  counting: z.boolean(),
});
/** What a kind takes. */
export type StorageKindTotal = z.infer<typeof StorageKindTotalSchema>;

/**
 * A drive the places live on: its total and free bytes (the OS's figures, read at the call; `null` when it does not answer) and
 * Onart's bytes on it (the places that are not read-only).
 */
export const StorageDriveSchema = z.object({
  drive: z.string(),
  totalBytes: z.int().nonnegative().nullable(),
  freeBytes: z.int().nonnegative().nullable(),
  onartBytes: z.int().nonnegative(),
  counting: z.boolean(),
});
/** A drive the places live on. */
export type StorageDrive = z.infer<typeof StorageDriveSchema>;

/**
 * Why a row of «Що займає місце» has no tick: `in-use` (the engine build in force), `updating` (a build being made, or any build
 * while an install, update or sync runs), `self-cleaning` (a cache, log or backup folder the studio bounds itself), `trash` (a trash:
 * freed by emptying it, `storage.emptyTrash`), `no-owner` (files in a model folder that no catalog knows: nothing here deletes them).
 */
export const StorageLockSchema = z.enum([
  'in-use',
  'updating',
  'self-cleaning',
  'trash',
  'no-owner',
]);
/** Why a row has no tick. */
export type StorageLock = z.infer<typeof StorageLockSchema>;

/**
 * How a row is deleted: its owner's own procedure and that procedure's input, so a row goes the way its catalog deletes it.
 * `model-file` → `models.deleteFile` (sent with `force`: the models it breaks come back in `broken`); `llm` → `llm.delete`;
 * `llm-file` → `llm.deleteFile` (a projector); `lora` → `loras.delete`; `helper` → `helpers.delete`; `project` → `projects.delete`
 * without `purge` (its frames go to the gallery's trash); `engine-build` → `storage.removeBuild`; `engine-cache` (the wheels a stopped
 * engine install keeps so its retry fetches only what is missing) → `storage.removeBuild` too.
 */
export const StorageFreeSchema = z.discriminatedUnion('via', [
  z.object({
    via: z.literal('model-file'),
    model: z.string().min(1),
    root: z.string().min(1),
    path: z.string().min(1),
  }),
  z.object({ via: z.literal('llm'), id: z.string().min(1) }),
  z.object({ via: z.literal('llm-file'), id: z.string().min(1) }),
  z.object({ via: z.literal('lora'), name: z.string().min(1) }),
  z.object({ via: z.literal('helper'), id: z.string().min(1) }),
  z.object({ via: z.literal('project'), projectId: ProjectIdSchema }),
  z.object({ via: z.literal('engine-build'), key: z.string().min(1) }),
  z.object({ via: z.literal('engine-cache'), key: z.string().min(1) }),
]);
/** How a row is deleted. */
export type StorageFree = z.infer<typeof StorageFreeSchema>;

/**
 * One row of «Що займає місце»: a model file, an engine build, a project, a cache folder or a trash, with its bytes measured on
 * disk. A row he can delete carries `free`, one he cannot carries `lock`: never both, never neither. A place in a read-only root is
 * never a row (the screen folds the read-only places apart).
 */
export const StorageItemSchema = z
  .object({
    /** The row's identity: stable between counts. */
    key: z.string().min(1),
    kind: StorageKindSchema,
    /** What the row is called: a file's name without its extension, a build's folder, a project's name. */
    label: z.string().min(1),
    /** The key of the place it lies in ({@link StoragePlaceSchema}'s `key`). */
    place: z.string().min(1),
    /** Where it lies as the screen names it: a model folder (`diffusion_models`), the engines' folder, a project's workspace. */
    folder: z.string().min(1),
    /** The drive it lives on (`E:`); empty when the path names none. */
    drive: z.string(),
    path: z.string().min(1),
    bytes: z.int().nonnegative(),
    owner: StorageOwnerSchema,
    /** The names of the installed models that need this file; empty for anything else. */
    usedBy: z.array(z.string()),
    /** A project's frames. */
    items: z.int().nonnegative().optional(),
    free: StorageFreeSchema.optional(),
    lock: StorageLockSchema.optional(),
  })
  .refine((item) => (item.free === undefined) !== (item.lock === undefined), {
    message: 'a row carries either free or lock',
  });
/** One row of «Що займає місце». */
export type StorageItem = z.infer<typeof StorageItemSchema>;

/**
 * Output of `storage.usage`: the last count, kept in the studio and counted again in the background (on start and after each act
 * that changes it), so a call never waits for a walk. `counting` is true while a count runs or a place is not counted to its end;
 * `measuredAt` is the newest figure's time (`null` before the first). `storage.changed` says to read it again.
 */
export const StorageUsageSchema = z.object({
  measuredAt: TimestampSchema.nullable(),
  counting: z.boolean(),
  kinds: z.array(StorageKindTotalSchema),
  drives: z.array(StorageDriveSchema),
  places: z.array(StoragePlaceSchema),
  /** Every row of «Що займає місце», the read-only places left out; built with the count, never at the call. */
  items: z.array(StorageItemSchema),
});
/** What takes the disk. */
export type StorageUsage = z.infer<typeof StorageUsageSchema>;

/**
 * Output of `storage.emptyTrash`: how many trashed frames were deleted for good through the frames' purge, and how many stayed in
 * the trash (one a running job reads, one whose drive is not there, one that lies in a read-only place).
 */
export const StorageEmptiedSchema = z.object({
  purged: z.int().nonnegative(),
  left: z.int().nonnegative(),
});
/** What emptying the trashes did. */
export type StorageEmptied = z.infer<typeof StorageEmptiedSchema>;

/**
 * Why `storage.removeBuild` refuses (`CONFLICT`, `details { reason }`): `in-use` (the build in force), `busy` (a build being made,
 * or an install, update or sync running), `not-ours` (a folder the studio did not make).
 */
export const BUILD_REMOVE_REFUSALS = ['in-use', 'busy', 'not-ours'] as const;
/** Why `storage.removeBuild` refuses. */
export type BuildRemoveRefusal = (typeof BUILD_REMOVE_REFUSALS)[number];

/** Input of `storage.removeBuild`: the key of a row whose `free` is `engine-build` or `engine-cache`. */
export const StorageRemoveBuildInputSchema = z.strictObject({ key: z.string().min(1) });
/** Input of `storage.removeBuild`. */
export type StorageRemoveBuildInput = z.infer<typeof StorageRemoveBuildInputSchema>;

/**
 * Output of `storage.removeBuild`: the bytes freed, and the files he added inside the build that stayed (the folder stays with them;
 * none: the folder is gone).
 */
export const StorageBuildRemovedSchema = z.object({
  freedBytes: z.int().nonnegative(),
  kept: z.object({ files: z.int().nonnegative(), bytes: z.int().nonnegative() }),
});
/** What removing an engine build did. */
export type StorageBuildRemoved = z.infer<typeof StorageBuildRemovedSchema>;

/** Data of `storage.changed`: the kinds whose figures were counted again; the usage is read again. */
export const StorageChangedSchema = z.object({
  kinds: z.array(StorageKindSchema).min(1),
});
/** Data of a `storage.changed` event. */
export type StorageChanged = z.infer<typeof StorageChangedSchema>;

/** The periods the trashes may be emptied after, in days; `null` is «Ніколи» (the default: nothing is emptied by itself). */
export const TRASH_AFTER_DAYS = [7, 30, 90] as const;
/** After how many days the studio empties a frame from the trash by itself; `null`: never. */
export const TrashAfterDaysSchema = z
  .union([z.literal(7), z.literal(30), z.literal(90)])
  .nullable();
/** After how many days the studio empties a frame from the trash by itself; `null`: never. */
export type TrashAfterDays = z.infer<typeof TrashAfterDaysSchema>;

/** The `storage` section of the settings: when the studio empties the trashes by itself. */
export const StorageSettingsSchema = z.strictObject({ trashAfterDays: TrashAfterDaysSchema });
/** The `storage` section of the settings. */
export type StorageSettings = z.infer<typeof StorageSettingsSchema>;

/** A partial change of the `storage` section: a missing key stays; `null` is «Ніколи». */
export const StorageSettingsPatchSchema = z.strictObject({
  trashAfterDays: TrashAfterDaysSchema.optional(),
});
/** A partial change of the `storage` section. */
export type StorageSettingsPatch = z.input<typeof StorageSettingsPatchSchema>;
