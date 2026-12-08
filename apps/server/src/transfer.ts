import { existsSync } from 'node:fs';
import { mkdir, statfs } from 'node:fs/promises';
import { homedir, hostname } from 'node:os';
import { join, parse } from 'node:path';

import {
  AppError,
  isRecord,
  LIBRARY_KINDS,
  pathPairFromWindows,
  slugify,
  TRANSFER_EXTENSION,
} from '@onart/contracts';
import { carriedSections, exportSections, freeName, importSections } from '@onart/core';
import {
  addLibraries,
  collectGallery,
  countNewLibraries,
  importGalleryFile,
  readLibraries,
  readManifest,
  readSettingsFile,
  systemClock,
  writeGalleryFile,
  writeSettingsFile,
} from '@onart/infra';

import { readConfigFile } from './config.ts';
import { withServersListed } from './settings-llm-servers.ts';
import { statusHolder } from './status-holder.ts';
import { TRANSFER_TABLE } from './transfer-table.ts';

import type { SettingsStore } from './settings.ts';
import type {
  TransferCause,
  TransferFileInput,
  TransferGalleryContents,
  TransferGalleryExportInput,
  TransferGalleryImportInput,
  TransferGalleryPreview,
  TransferSettingsExportInput,
  TransferSettingsImported,
  TransferSettingsPreview,
  TransferStatus,
  TransferWritten,
} from '@onart/contracts';
import type { EventBus, IdGen, MoveGallery } from '@onart/core';
import type { Libraries, Made, Progress } from '@onart/infra';
import type { DatabaseSync } from 'node:sqlite';
import type { Logger } from 'pino';

/** The use cases of the `transfer` group. */
export interface TransferRoutes {
  exportSettings: (input: TransferSettingsExportInput) => Promise<TransferWritten>;
  previewSettings: (input: TransferFileInput) => Promise<TransferSettingsPreview>;
  importSettings: (input: TransferFileInput) => Promise<TransferSettingsImported>;
  galleryContents: () => Promise<TransferGalleryContents>;
  exportGallery: (input: TransferGalleryExportInput) => Promise<TransferStatus>;
  previewGallery: (input: TransferFileInput) => Promise<TransferGalleryPreview>;
  importGallery: (input: TransferGalleryImportInput) => Promise<TransferStatus>;
  transferStatus: () => TransferStatus;
  cancelTransfer: () => TransferStatus;
}

/** What the transfer is built over. */
export interface TransferDeps {
  readonly db: DatabaseSync;
  readonly dataDir: string;
  readonly settings: SettingsStore;
  /** Hears `transfer.status` as a gallery act moves on and ends, and `library.changed` for the items a settings import added. */
  readonly bus: EventBus;
  readonly galleryMove: Pick<MoveGallery, 'guard'>;
  readonly ids: IdGen;
  /** The app's version, written into each file. */
  readonly version: string;
  /** Where a file goes when the call names no folder: the PC's Downloads folder unless a test gives its own. */
  readonly exportFolder?: string | undefined;
  /** Aborted when the studio stops: a running export or import ends as cancelled. */
  readonly stopping: AbortSignal;
  readonly log: Logger;
}

/** What one long act ends with. */
interface Finished {
  readonly frames: number;
  readonly workspaces: number;
  readonly bytes: number;
  /** The frames an export left out for a missing file; 0 for an import. */
  readonly skipped: number;
}

/** Why a long act failed, from its error: the stop, the room, a file not ours, or the copy. */
const causeOf = (error: unknown, signal: AbortSignal): TransferCause => {
  if (signal.aborted) {
    return 'cancelled';
  }
  const reason =
    error instanceof AppError && isRecord(error.details) ? error.details.reason : undefined;
  return reason === 'low-disk' ? 'room' : reason === 'format' ? 'format' : 'copy';
};

/** A new file in `folder` named `<stem>-<date>.zip`, numbered when that name is taken. */
const freeFile = async (folder: string, stem: string): Promise<string> => {
  await mkdir(folder, { recursive: true });
  const base = `${stem}-${systemClock.now().toISOString().slice(0, 10)}`;
  const name = freeName(base, '-', (one) =>
    existsSync(join(folder, `${one}${TRANSFER_EXTENSION}`)),
  );
  return join(folder, `${name}${TRANSFER_EXTENSION}`);
};

/** The free bytes of a folder's drive, or `null` when they cannot be told. */
const freeBytesOf = async (folder: string): Promise<number | null> => {
  try {
    const facts = await statfs(existsSync(folder) ? folder : parse(folder).root);
    return facts.bavail * facts.bsize;
  } catch {
    return null; // the drive did not answer: the preview says the room is unknown
  }
};

/** The one long act at a time (a gallery's export or import), its status and its stop. */
const makeRunner = (deps: TransferDeps) => {
  let controller: AbortController | undefined;
  // a step of the copy is told at most once per gap, every other change at once (`transfer.status`)
  const { current, settle } = statusHolder<TransferStatus>({ state: 'idle' }, (data) => {
    deps.bus.publish({ type: 'transfer.status', data });
  });
  const start = (
    act: 'export' | 'import',
    file: string,
    total: number,
    work: (signal: AbortSignal, progress: Progress) => Promise<Finished>,
  ): TransferStatus => {
    if (controller !== undefined) {
      throw new AppError('CONFLICT', 'Another export or import runs', {
        details: { reason: 'running' },
      });
    }
    const own = new AbortController();
    const signal = AbortSignal.any([own.signal, deps.stopping]);
    const pair = pathPairFromWindows(file);
    const run = deps.galleryMove.guard(() =>
      work(signal, (done, bytes) => {
        settle({ state: 'running', act, file: pair, bytes, bytesDone: done }, true);
      }),
    );
    controller = own;
    settle({ state: 'running', act, file: pair, bytes: total, bytesDone: 0 });
    void run
      .then((ended) => {
        settle({ state: 'done', act, file: pair, ...ended });
      })
      .catch((error: unknown) => {
        const cause = causeOf(error, signal);
        deps.log.warn({ err: error, act, cause }, 'a gallery transfer failed');
        const reason = error instanceof Error ? error.message : String(error);
        settle({ state: 'failed', act, file: pair, reason: reason || cause, cause });
      })
      .finally(() => {
        controller = undefined;
      });
    return current();
  };
  return {
    start,
    status: current,
    cancel: () => {
      controller?.abort();
      return current();
    },
  };
};

/** A kind of the saved library, as `library.changed` names it. */
type LibraryKind = (typeof LIBRARY_KINDS)[number];

/** The library kinds a settings import added to (`library.changed`): the profiles, and each kind of saved text the file holds. */
const addedKinds = (
  libraries: Libraries,
  counts: readonly { library: string; added: number }[],
): LibraryKind[] => {
  const grew = (library: string): boolean =>
    counts.some((one) => one.library === library && one.added > 0);
  const texts = grew('presets')
    ? LIBRARY_KINDS.filter((kind) => libraries.presets.some((row) => row.kind === kind))
    : [];
  return [...(grew('profiles') ? (['profiles'] as const) : []), ...texts];
};

/** A settings file as it was read. */
type SettingsRead = Awaited<ReturnType<typeof readSettingsFile>>;

/** The settings file's side: export, the confirm's preview and the import. */
const settingsActs = (deps: TransferDeps, made: () => Made, folderOf: (one?: string) => string) => {
  const stored = async (): Promise<Record<string, unknown>> => {
    const raw = await readConfigFile(join(deps.dataDir, 'config.json'));
    return isRecord(raw) ? raw : {};
  };
  /** What the file would leave of the settings `here`; the assistant's one server of an older config, here or in the file, is read as the list first: the servers go only with the keys. */
  const planFrom = (read: SettingsRead, here: Readonly<Record<string, unknown>>) =>
    importSections(
      withServersListed(read.sections, read.manifest.secrets),
      withServersListed(here, true),
      TRANSFER_TABLE,
      read.manifest.sections,
    );
  const planOf = async (file: string) => {
    const read = await readSettingsFile(file);
    return { read, plan: planFrom(read, await stored()) };
  };
  return {
    exportSettings: async ({ secrets = false, folder }: TransferSettingsExportInput) => {
      const file = await freeFile(folderOf(folder), 'Onart-settings');
      const bytes = await writeSettingsFile(file, made(), {
        secrets,
        names: carriedSections(TRANSFER_TABLE, secrets),
        sections: exportSections(withServersListed(await stored(), true), TRANSFER_TABLE, secrets),
        libraries: readLibraries(deps.db),
      });
      return { file: pathPairFromWindows(file), bytes };
    },
    previewSettings: async ({ file }: TransferFileInput) => {
      const { read, plan } = await planOf(file);
      return {
        manifest: read.manifest,
        changes: [...plan.changes],
        kept: [...plan.kept],
        libraries: countNewLibraries(deps.db, read.libraries),
      };
    },
    importSettings: async ({ file }: TransferFileInput) => {
      const read = await readSettingsFile(file);
      // the libraries first: their check and their one transaction refuse a file whole before any setting changes
      const libraries = addLibraries(deps.db, file, read.libraries, deps.ids);
      // the plan is made from the settings as they stand when the write takes its turn in the settings' queue: a write made before it is kept
      let changes: readonly string[] = [];
      await deps.settings.replaceSections((here) => {
        const plan = planFrom(read, here);
        changes = plan.changes;
        return plan.next;
      });
      for (const kind of addedKinds(read.libraries, libraries)) {
        deps.bus.publish({ type: 'library.changed', data: { kind } });
      }
      return { changes: [...changes], libraries };
    },
  };
};

/** The gallery file's side: what can go, the export, the preview and the import as jobs of the runner. */
const galleryActs = (
  deps: TransferDeps,
  made: () => Made,
  folderOf: (one?: string) => string,
  runner: ReturnType<typeof makeRunner>,
) => {
  const gallery = (): string => deps.settings.pathsInForce().gallery;
  /** The manifest of a gallery file; a settings file is refused as no gallery. */
  const galleryManifest = async (file: string) => {
    const manifest = await readManifest(file);
    if (manifest.format !== 'onart-gallery') {
      throw new AppError('INVALID_INPUT', `${file} holds settings, not a gallery`, {
        details: { reason: 'format' },
      });
    }
    return manifest;
  };
  return {
    galleryContents: async () => ({ workspaces: [...(await collectGallery(deps.db)).workspaces] }),
    exportGallery: async ({ workspaces, folder }: TransferGalleryExportInput) => {
      const collected = await collectGallery(deps.db, workspaces);
      const [only, ...more] = collected.rows.workspaces;
      // a file of one workspace says which in its name
      const stem =
        only !== undefined && more.length === 0
          ? `Onart-gallery-${slugify(String(only.name ?? ''), 'workspace')}`
          : 'Onart-gallery';
      const file = await freeFile(folderOf(folder), stem);
      const total = collected.files.reduce((sum, one) => sum + one.bytes, 0);
      return runner.start('export', file, total, async (signal, progress) => ({
        bytes: await writeGalleryFile(collected, file, made(), { signal, progress }),
        frames: collected.rows.frames.length,
        workspaces: collected.rows.workspaces.length,
        skipped: collected.skipped,
      }));
    },
    previewGallery: async ({ file }: TransferFileInput) => {
      const manifest = await galleryManifest(file);
      const names = new Set(
        (deps.db.prepare('SELECT name FROM workspaces').all() as { name: string }[]).map(
          (row) => row.name,
        ),
      );
      const place = gallery();
      return {
        manifest,
        workspaces: manifest.workspaces.map((one) => ({ ...one, nameTaken: names.has(one.name) })),
        drive: parse(place).root.slice(0, 2).toUpperCase(),
        freeBytes: await freeBytesOf(place),
      };
    },
    importGallery: async ({ file, workspaces }: TransferGalleryImportInput) => {
      const manifest = await galleryManifest(file);
      const chosen = manifest.workspaces.filter((one) => workspaces?.includes(one.id) ?? true);
      const total = chosen.reduce((sum, one) => sum + one.bytes, 0);
      return runner.start('import', file, total, async (signal, progress) => ({
        ...(await importGalleryFile({
          db: deps.db,
          file,
          workspaces,
          gallery: gallery(),
          ids: deps.ids,
          signal,
          progress,
        })),
        skipped: 0,
      }));
    },
  };
};

/**
 * The `transfer` group over the studio's database, settings and gallery: the settings file written and read at once, a gallery's
 * export and import as one job at a time with its bytes done, stopped by `transfer.cancel` or the studio's stop.
 */
export const buildTransfer = (deps: TransferDeps): TransferRoutes => {
  const made = (): Made => ({
    app: deps.version,
    pc: hostname(),
    createdAt: systemClock.now().toISOString(),
  });
  const folderOf = (folder?: string): string =>
    folder ?? deps.exportFolder ?? join(homedir(), 'Downloads');
  const runner = makeRunner(deps);
  return {
    ...settingsActs(deps, made, folderOf),
    ...galleryActs(deps, made, folderOf, runner),
    transferStatus: runner.status,
    cancelTransfer: runner.cancel,
  };
};
