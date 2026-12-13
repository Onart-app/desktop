import { z } from 'zod';

import { JobIdSchema, Sha256Schema } from './ids.ts';
import { PRODUCT_REPO_URL } from './product.ts';

/** The repository the studio reads its releases from while `update.repo` is not set: the product's home (`owner/name`), the one place its address is written. */
export const UPDATE_DEFAULT_REPO: string = PRODUCT_REPO_URL.replace('https://github.com/', '');

/** The suffix of the file that holds an installer's SHA-256 beside it in a release (`<installer>.exe.sha256`). */
export const UPDATE_HASH_SUFFIX = '.sha256';

/**
 * A GitHub repository as `owner/name`: letters, digits, `_`, `-` and `.`, neither part made of dots only (a path of dots would leave the
 * releases' address).
 */
const REPO_PATTERN = /^(?!\.+\/)[A-Za-z0-9_.-]{1,100}\/(?!\.+$)[A-Za-z0-9_.-]{1,100}$/;

/** A repository `owner/name`. */
export const UpdateRepoSchema = z.string().regex(REPO_PATTERN, 'A repository is owner/name');

/** The «Оновлення» part of `settings.get`: the repository the releases are read from (public, read with no key). */
export const UpdateSettingsSchema = z.object({
  repo: UpdateRepoSchema,
});
/** The «Оновлення» part of `settings.get`. */
export type UpdateSettings = z.infer<typeof UpdateSettingsSchema>;

/** A change of the update settings; a missing key stays, `''` forgets the repository (it then reads as the default). Only the user sets them: `settings.set` naming `update` is PC-only and refused to an agent. */
export const UpdateSettingsPatchSchema = z.strictObject({
  repo: z
    .string()
    .trim()
    .refine((text) => text === '' || REPO_PATTERN.test(text), 'A repository is owner/name')
    .optional(),
});
/** A change of the update settings. */
export type UpdateSettingsPatch = z.input<typeof UpdateSettingsPatchSchema>;

/** The update settings as `config.json` holds them: a repository other than the default, absent when not set. */
export const UpdateFileSchema = z.strictObject({
  repo: UpdateRepoSchema.optional(),
});
/** The update settings as `config.json` holds them. */
export type UpdateFile = z.infer<typeof UpdateFileSchema>;

/**
 * One file of a release the studio will need to install it: its name, the address that serves its bytes, its size and the SHA-256 the
 * release states for it (GitHub's digest of the asset; absent when it states none: the act then fails `hash-missing`).
 */
export const UpdateAssetSchema = z.object({
  name: z.string().min(1),
  url: z.string().min(1),
  bytes: z.number().int().nonnegative(),
  sha256: Sha256Schema.optional(),
});
/** One file of a release. */
export type UpdateAsset = z.infer<typeof UpdateAssetSchema>;

/** A release newer than the running version, with the two files that make it installable. */
export const UpdateReleaseSchema = z.object({
  /** The version as semver, no leading `v`. */
  version: z.string().min(1),
  /** The release's notes as its author wrote them (Markdown), empty when there are none. */
  notes: z.string(),
  /** When the release was published (ISO 8601), or null when the feed does not say. */
  publishedAt: z.string().nullable(),
  /** The installer (`.exe`). */
  installer: UpdateAssetSchema,
  /** The `<installer>.sha256` file the release publishes beside it: it marks the release installable and is never fetched. */
  hash: UpdateAssetSchema,
});
/** A release newer than the running version. */
export type UpdateRelease = z.infer<typeof UpdateReleaseSchema>;

/**
 * Why the last check could not tell: `offline` (GitHub did not answer, limited an anonymous reader, or answered what the studio cannot
 * read), `not-found` (the repository, or a release in it, is not there).
 */
export const UPDATE_PROBLEMS = ['offline', 'not-found'] as const;
/** The schema of why a check could not tell. */
export const UpdateProblemSchema = z.enum(UPDATE_PROBLEMS);
/** Why the last check could not tell. */
export type UpdateProblem = z.infer<typeof UpdateProblemSchema>;

/**
 * What the installing act waits for before it starts: a frame that runs (`job`, with its id), frames that wait (`queue`), a call of
 * the assistant (`helper`), a model download (`download`), the engine's install (`engine`), or the anonymous session the user holds
 * open (`session`). The act waits for each to end; it never cuts any.
 */
export const UPDATE_WAIT_KINDS = [
  'job',
  'queue',
  'helper',
  'download',
  'engine',
  'session',
] as const;
/** One thing the act waits for. */
export const UpdateWaitSchema = z.object({
  kind: z.enum(UPDATE_WAIT_KINDS),
  /** The running frame's id when `kind` is `job`, else null. */
  job: JobIdSchema.nullable(),
});
/** One thing the act waits for. */
export type UpdateWait = z.infer<typeof UpdateWaitSchema>;

/**
 * Where the act stood when it failed, and why. Every failure before the stop changes nothing: the studio goes on as it was.
 * `download-failed` (the installer could not be fetched), `hash-differs` (its SHA-256 is not the one the release names),
 * `hash-missing` (the release states no SHA-256 for the installer), `no-room` (the disk has no room for the installer or a copy), `copy-failed`
 * (a copy of the database or the config could not be made), `no-shell` (no app window took over to stop the studio and run the
 * installer).
 */
export const UPDATE_FAILURES = [
  'download-failed',
  'hash-differs',
  'hash-missing',
  'no-room',
  'copy-failed',
  'no-shell',
] as const;
/** Why the act failed. */
export const UpdateFailureSchema = z.enum(UPDATE_FAILURES);
/** Why the act failed. */
export type UpdateFailure = z.infer<typeof UpdateFailureSchema>;

/** The steps of the act, in order; a failure names the one it was in. */
export const UPDATE_STAGES = ['downloading', 'verifying', 'copying', 'stopping'] as const;
/** One step of the act. */
export type UpdateStage = (typeof UPDATE_STAGES)[number];

/**
 * Where the «Оновити» act stands: `idle` (none runs), `waiting` (for the studio's work to end), `downloading` (with the bytes so far),
 * `verifying` (the installer's SHA-256), `keeping` (the installer of the version that runs now is fetched from its own release and kept
 * as the way back, when none is kept; its failure never stops the act), `copying` (the database and the config), `stopping` (the studio is handed to the app window,
 * which stops it, runs the installer `installer` from the updates folder and exits), `failed` (before the stop, nothing changed),
 * `engine` (this process started on the new version after an update and builds the engine that version pins, beside the one in use;
 * it ends in `updated`), and `updated` (this process started on the new version after an update: «Оновлено до X.Y.Z»).
 */
export const UpdateActSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('idle') }),
  z.object({ state: z.literal('waiting'), holds: z.array(UpdateWaitSchema) }),
  z.object({
    state: z.literal('downloading'),
    received: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  }),
  z.object({ state: z.literal('verifying') }),
  z.object({
    state: z.literal('keeping'),
    received: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  }),
  z.object({ state: z.literal('copying') }),
  z.object({
    state: z.literal('stopping'),
    /** The installer to run; absent when the stop is another copy's ask (`reason`). */
    installer: z.string().min(1).optional(),
    /** Set when the studio stops to make way for another copy of Onart; the app window closes with it. */
    reason: z.literal('other-copy').optional(),
  }),
  z.object({
    state: z.literal('failed'),
    stage: z.enum(UPDATE_STAGES).nullable(),
    reason: UpdateFailureSchema,
  }),
  z.object({
    state: z.literal('engine'),
    /** The version this process runs after the update. */
    to: z.string().min(1),
    /** The engine install's step, 1-based; 0 before the first. */
    index: z.number().int().nonnegative(),
    /** How many steps the engine install has; 0 before the first. */
    total: z.number().int().nonnegative(),
  }),
  z.object({ state: z.literal('updated'), from: z.string().min(1), to: z.string().min(1) }),
]);
/** Where the act stands. */
export type UpdateAct = z.infer<typeof UpdateActSchema>;

/** The act at rest. */
export const UPDATE_ACT_IDLE: UpdateAct = { state: 'idle' };

/** The folder of the data folder that holds the installers and the update record (`<data>\updates`). */
export const UPDATE_FOLDER = 'updates';

/** The update record's file name in {@link UPDATE_FOLDER}. */
export const UPDATE_RECORD_FILE = 'update.json';

/** The arguments the installer is run with: silent, over the running install's folder as an update, starting the app at its end. */
export const UPDATE_INSTALLER_ARGS = ['/S', '--updated', '--force-run'] as const;

/**
 * What the update leaves for the next start, `<data>\updates\update.json`: the version it came from and the one it installs, the
 * installer's file name, the previous installer kept for the way back (null when the running version was not installed by an update),
 * and how far it got. `handed`: the studio is to be stopped for the installer, so the first start of `to` is the one to judge;
 * `claimed`: the app window took the hand-over and has begun its stop (the studio's act no longer withdraws the record, and a start
 * judges it as `handed`); `started`: `to` started cleanly; `failed`: its first start could not migrate, the copies were put back.
 */
export const UpdateRecordSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  state: z.enum(['handed', 'claimed', 'started', 'failed']),
  installer: z.string().min(1),
  previous: z.string().min(1).nullable(),
});
/** The update record. */
export type UpdateRecord = z.infer<typeof UpdateRecordSchema>;

/** The file in {@link UPDATE_FOLDER} that names the installer kept for the running version, apart from the update record (which a withdrawn update clears). */
export const UPDATE_KEPT_FILE = 'kept.json';

/** What {@link UPDATE_KEPT_FILE} holds: the version that started cleanly after an update and the installer that installed it, still kept as its way back. */
export const UpdateKeptSchema = z.object({
  version: z.string().min(1),
  installer: z.string().min(1),
});
/** The kept installer's pointer. */
export type UpdateKept = z.infer<typeof UpdateKeptSchema>;

/** Whether the first start of the record's `to` is the one to judge: the studio was handed over, and the app window may have claimed it. */
export const isHandedOver = (record: Pick<UpdateRecord, 'state'>): boolean =>
  record.state === 'handed' || record.state === 'claimed';

/**
 * What `update.status` answers and the `update.status` event carries: the running version, the newer release when one stands (the last
 * good check's answer, kept while the studio is offline), why the last check could not tell, the time of the last good one, and where
 * the installing act stands.
 */
export const UpdateStatusSchema = z.object({
  /** The running version, the app's own. */
  running: z.string().min(1),
  /** The repository the releases are read from now. */
  repo: z.string(),
  /** A check is on its way. */
  checking: z.boolean(),
  /** The last check that read an answer from the repository (ISO 8601); null before the first. */
  checkedAt: z.string().nullable(),
  /** The newer release, or null while the running version is the newest (or nothing is known). */
  available: UpdateReleaseSchema.nullable(),
  /** Why the last check could not tell, or null when it could. */
  problem: UpdateProblemSchema.nullable(),
  /** Where the installing act stands. */
  act: UpdateActSchema,
});
/** What `update.status` answers. */
export type UpdateStatus = z.infer<typeof UpdateStatusSchema>;
