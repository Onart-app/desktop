import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute, join, normalize, relative, resolve } from 'node:path';

import { AppError, TorchDeviceSchema } from '@onart/contracts';
import { z } from 'zod';

import { recordedBuild } from './install/record.ts';

import type { TorchBuild, TorchDevice } from '@onart/contracts';

const InstallJsonSchema = z.object({
  comfyui: z.object({ tag: z.string().min(1), commit: z.string().min(1) }),
  lock: z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  /** How ComfyUI came: a `git` checkout (the first installs) or an `archive`; a record from before says neither. */
  source: z.enum(['git', 'archive']).optional(),
  /** The node packs the install put in `custom_nodes`; a record from before has none. */
  packs: z.array(z.object({ name: z.string().min(1), commit: z.string().min(1) })).optional(),
  /** What the install put in the home (relative to it); a record from before the list reads as its `paths`. */
  files: z.array(z.string().min(1)).optional(),
  /** The install's torch check: the build and the device it ran on. A record from before the builds has neither. */
  torch: z
    .object({
      build: z.string().optional(),
      device: TorchDeviceSchema.nullable().optional(),
      cudaAvailable: z.boolean().optional(),
    })
    .nullish(),
  paths: z.object({
    home: z.string().min(1),
    python: z.string().min(1),
    launch: z.string().min(1),
    comfyDir: z.string().min(1),
    modelPaths: z.string().min(1),
  }),
});

/** Where the installed engine lives, from `engines/comfy/install.json`. */
export interface EngineInstall {
  /** The engine home, e.g. `E:\MyStudio\engines\comfy`. */
  readonly home: string;
  /** The venv launcher `<home>\.venv\Scripts\python.exe`. */
  readonly python: string;
  /** `<home>\launch.py`. */
  readonly launch: string;
  /** The ComfyUI checkout. */
  readonly comfyDir: string;
  /** The rendered `extra_model_paths.yaml`. */
  readonly modelPaths: string;
  /** The pinned ComfyUI tag, e.g. `v0.40.0`. */
  readonly comfyuiTag: string;
  /** The ComfyUI commit the record names. */
  readonly comfyuiCommit: string;
  /** The node packs the record names, each with its commit (none for a record from before the packs). */
  readonly packs: readonly { readonly name: string; readonly commit: string }[];
  /** sha256 of the build's lock (LF): tells a stale install from the shipped lock; a frame's key names `keyLock` instead. */
  readonly lockSha256: string;
  /** The torch the engine runs on. */
  readonly torch: EngineTorch;
}

/** The torch an installed engine runs on: its build, and the device the install's check ran on (null: the processor). */
export interface EngineTorch {
  readonly build: TorchBuild;
  readonly device: TorchDevice | null;
}

/**
 * The torch of a record. A record from before the builds were told apart is `cu130`, and its device is the CUDA one its check
 * found (unnamed), unless that check saw none.
 */
const torchOf = (torch: z.infer<typeof InstallJsonSchema>['torch']): EngineTorch => ({
  build: recordedBuild({ torch }),
  device:
    torch?.device !== undefined
      ? torch.device
      : torch?.cudaAvailable === false
        ? null
        : { kind: 'cuda', name: null, totalMb: null },
});

/** The folder as a comparable key: absolute, no trailing separator, one case (Windows paths are not case-sensitive). */
const folderKey = (folder: string): string => resolve(folder).toLowerCase();

/**
 * What the record says the engine cannot run without: its own list, else (a record written before the list) the
 * launcher, the checkout's entry and the venv's Python from its `paths`.
 */
const trackedOf = (
  files: readonly string[] | undefined,
  paths: { launch: string; comfyDir: string; python: string },
): readonly string[] => files ?? [paths.launch, join(paths.comfyDir, 'main.py'), paths.python];

/** Whether the tracked `entry` is there. */
const isThere = (home: string, entry: string): boolean =>
  existsSync(normalize(isAbsolute(entry) ? entry : join(home, entry)));

/** The tracked entries that are not there; a relative one is the home's. A stat each, nothing read. */
const missingFiles = (home: string, tracked: readonly string[]): string[] =>
  tracked.filter((entry) => !isThere(home, entry));

/** How many missing entries the error's message names. */
const NAMED_MISSING = 3;

type InstallJson = z.infer<typeof InstallJsonSchema>;

/** The records read, by file: the install writes `install.json` by replacing it, so a changed record changes its identity. */
const READ_RECORDS = new Map<string, { identity: string; record: InstallJson }>();

/** How many engine folders' records are kept (the studio has one; a test or a moved folder adds a few). */
const KEPT_RECORDS = 4;

/** The record of `file`, parsed; read again only when the file is another one (an install, a sync) than the last read. */
const recordOf = async (file: string): Promise<InstallJson> => {
  let stats;
  try {
    stats = await stat(file, { bigint: true });
  } catch (error) {
    throw new AppError(
      'ENGINE_UNAVAILABLE',
      `the engine is not installed (${file} is missing): install it from the studio (environment.install)`,
      { cause: error },
    );
  }
  const identity = `${String(stats.ino)}:${String(stats.size)}:${String(stats.mtimeNs)}`;
  const kept = READ_RECORDS.get(file);
  if (kept?.identity === identity) {
    return kept.record;
  }
  READ_RECORDS.delete(file);
  let json: unknown;
  try {
    json = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  } catch (error) {
    // A cut-off write or a hand edit: the studio still starts, the status explains.
    throw new AppError('ENGINE_UNAVAILABLE', `${file} is not an engine install record`, {
      cause: error,
    });
  }
  const parsed = InstallJsonSchema.safeParse(json);
  if (!parsed.success) {
    throw new AppError('ENGINE_UNAVAILABLE', `${file} is not an engine install record`, {
      cause: parsed.error,
    });
  }
  if (READ_RECORDS.size >= KEPT_RECORDS) {
    READ_RECORDS.delete(READ_RECORDS.keys().next().value ?? file);
  }
  READ_RECORDS.set(file, { identity, record: parsed.data });
  return parsed.data;
};

/** `entry` under `home` when it lay under `recorded` (the home a record names), else as it is. */
export const rebased = (entry: string, recorded: string, home: string): string => {
  if (!isAbsolute(entry)) {
    return entry;
  }
  const from = relative(recorded, entry);
  return from === '' || (!from.startsWith('..') && !isAbsolute(from)) ? join(home, from) : entry;
};

/**
 * Whether `home` holds an install record whose files are there, judged by the folder itself: a record that moved with its folder
 * (an engines root moved by hand) still names the old home, and its files are looked for at the same places under this one.
 * What a picked engines root counts as an installed home; reading the engine to run it stays {@link readEngineInstall}'s.
 */
export const holdsEngineRecord = async (home: string): Promise<boolean> => {
  let record: InstallJson;
  try {
    record = await recordOf(join(home, 'install.json'));
  } catch (error) {
    if (error instanceof AppError && error.code === 'ENGINE_UNAVAILABLE') return false;
    throw error;
  }
  const tracked = trackedOf(record.files, record.paths).map((entry) =>
    rebased(entry, record.paths.home, home),
  );
  return missingFiles(home, tracked).length === 0;
};

/**
 * The entries of `<home>` the install record lists (the launcher, the ComfyUI entry, the venv's Python and the managed Python, and
 * the folder of each node pack it fetched into `custom_nodes`), as absolute paths: the engine's own file list, which a move of the
 * folder clears the old home by. Read from the record alone, so it answers for a home whose files are partly gone.
 * `ENGINE_UNAVAILABLE` when there is no usable record.
 */
export const trackedEngineEntries = async (home: string): Promise<string[]> => {
  const record = await recordOf(join(home, 'install.json'));
  const files = trackedOf(record.files, record.paths).map((entry) => {
    const place = rebased(entry, record.paths.home, home);
    return isAbsolute(place) ? place : join(home, place);
  });
  return [...files, ...(record.packs ?? []).map((pack) => join(home, 'custom_nodes', pack.name))];
};

/**
 * Reads `<home>\install.json`, which the install writes last, and looks for the files it lists. The record is read and
 * parsed once per change of the file (an install, a sync, a removal); the stat of each tracked file runs on every call. Throws
 * `ENGINE_UNAVAILABLE` when the engine is not installed, the file is not understood
 * (invalid JSON included: the server then starts with an unavailable stand-in), it
 * names another engine folder (a folder copied by hand carries the old home's record, and
 * reading it as installed would run the old engine; moving the engine is a reinstall) or a file it lists
 * is gone (an engine deleted by hand, whole or in part, reads as not installed).
 */
export const readEngineInstall = async (home: string): Promise<EngineInstall> => {
  const file = join(home, 'install.json');
  const record = await recordOf(file);
  const { paths, comfyui } = record;
  if (folderKey(paths.home) !== folderKey(home)) {
    throw new AppError(
      'ENGINE_UNAVAILABLE',
      `${file} describes the engine folder ${paths.home}, not this one: the engine is not installed here, install it again`,
    );
  }
  const missing = missingFiles(home, trackedOf(record.files, paths));
  if (missing.length > 0) {
    throw new AppError(
      'ENGINE_UNAVAILABLE',
      `the engine's files are gone from ${home} (${missing.slice(0, NAMED_MISSING).join(', ')}): install it again from the studio (environment.install)`,
    );
  }
  return {
    ...paths,
    comfyuiTag: comfyui.tag,
    comfyuiCommit: comfyui.commit,
    packs: record.packs ?? [],
    lockSha256: record.lock.sha256,
    torch: torchOf(record.torch),
  };
};
