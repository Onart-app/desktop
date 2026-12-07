import { AppError, parseHelperId, sourceFileName } from '@onart/contracts';

import {
  gatedConflict,
  needsKeyField,
  pinnedUrl,
  reasonOf,
  writableRoot,
} from '../../hub/index.ts';
import { conflictRefusal } from '../../system/index.ts';
import { entryFiles } from '../domain/files.ts';

import type { HelperCatalog } from './catalog.ts';
import type { HelperFolders, HelperHubClient, HelperOrigin } from './ports.ts';
import type { HelperEntry, HelperFetch } from '../domain/entry.ts';
import type { EntryFile } from '../domain/files.ts';
import type { KeySet, ModelRoots } from '../../hub/index.ts';
import type { DownloadSource } from '../../models/index.ts';
import type { HelperId, HelperRow } from '@onart/contracts';

/** One file of a download: where it is fetched from and what to store once it has landed. */
export interface HelperPlannedFile {
  /** The role the row's runner names the file by. */
  readonly role: string;
  /** Fetch into `<root>/<source.folder>`. */
  readonly source: DownloadSource;
  /** What to store once the file has landed and passed its check; its `sha256` is the one the downloader read. */
  readonly origin: Omit<HelperOrigin, 'sha256'>;
}

/**
 * What a download request comes to. `present`: every file of the row is installed. `active`: it is queued or downloading. `ready`:
 * fetch each of `files` (the row's files that are not placed: all of them for a model of one file) under `root`.
 */
export type HelperDownloadPlan =
  | { readonly kind: 'present' | 'active'; readonly row: HelperRow }
  | {
      readonly kind: 'ready';
      readonly row: HelperRow;
      readonly files: readonly HelperPlannedFile[];
      /** The model root the files go under (the first one that is not read-only). */
      readonly root: string;
    };

/** Plans `helpers.download`. */
export type PlanHelperDownload = (id: HelperId) => Promise<HelperDownloadPlan>;

/** What `makePlanHelperDownload` needs. */
export interface PlanHelperDownloadDeps {
  catalog: Pick<HelperCatalog, 'snapshot'>;
  hub: Pick<HelperHubClient, 'repo'>;
  /** Where a file lies in the roots: a planned file that already lies in a read-only root is not whole there (the plan fetches only absent files), so the engine would read that copy first. */
  folders: Pick<HelperFolders, 'find'>;
  roots: ModelRoots;
  /** Whether a source's token is stored: without it a gated repo's file is refused (`gated`); with it it downloads (the download itself stops as `denied` when Hugging Face refuses the account). */
  keySet?: KeySet;
}

/** A segment of a folder or a file the engine and Windows both read as written: no dot-only name, no odd character. */
const SAFE_SEGMENT = /^(?!\.{1,2}$)[\w.+()-]+$/;
/** A segment of a folder the source names is the downloader's: `[\w.-]`. */
const FOLDER_SEGMENT = /^(?!\.{1,2}$)[\w.-]+$/;

/** The address, size and check a request fetches by, once a `repo` fetch is resolved at its commit. */
interface Resolved {
  readonly url: string;
  readonly bytes: number;
  readonly sha256?: string | undefined;
  readonly gitBlob?: string | undefined;
}

/**
 * A file's fetch as a pinned address: a listed address as it is, a repo file read at its commit now (a listing carries no sizes), so the
 * download names the commit it was planned at.
 * @throws {AppError} `CONFLICT` (`gated`, `offline`, `rate-limited`, `no-direct-file`), `NOT_FOUND`.
 */
async function resolveFetch(
  deps: PlanHelperDownloadDeps,
  id: HelperId,
  entry: HelperEntry,
  fetch: HelperFetch | undefined,
): Promise<Resolved> {
  if (fetch === undefined) {
    throw conflictRefusal('no-direct-file', `${entry.name} has no file the studio can fetch`, {
      id,
    });
  }
  if ('url' in fetch) {
    return fetch;
  }
  if (needsKeyField({ id: fetch.repo, gated: entry.gated === true }, deps.keySet).keyLocked) {
    throw gatedConflict(fetch.repo);
  }
  const repo = await deps.hub.repo(fetch.repo).catch((error: unknown) => {
    const reason = reasonOf(error);
    if (reason === 'gated') {
      throw gatedConflict(fetch.repo);
    }
    if (reason === 'offline' || reason === 'rate-limited') {
      throw conflictRefusal(
        reason,
        `Hugging Face is not available for ${fetch.repo}: ${reason}`,
        { id },
        error,
      );
    }
    throw error;
  });
  const file = repo.siblings.find((sibling) => sibling.path === fetch.path);
  if (file === undefined || repo.sha === undefined) {
    throw new AppError('NOT_FOUND', `${fetch.repo} has no file ${fetch.path}`, {
      details: { repo: fetch.repo, path: fetch.path },
    });
  }
  return {
    url: pinnedUrl(fetch.repo, repo.sha, fetch.path),
    bytes: file.bytes ?? 0,
    sha256: file.sha256,
    gitBlob: file.sha256 === undefined ? file.blobId : undefined,
  };
}

/** The folder under the root a file goes to: its role's folder and the folders of its path, with each segment checked. */
function folderOf(id: HelperId, file: EntryFile, url: string): string {
  const parts = file.file.split('/');
  const name = parts.pop() ?? '';
  if (
    !SAFE_SEGMENT.test(name) ||
    !parts.every((part) => FOLDER_SEGMENT.test(part)) ||
    sourceFileName({ url }) !== name
  ) {
    throw conflictRefusal(
      'path',
      `Cannot save ${file.file}: Windows or the engine would read its name differently`,
      { id },
    );
  }
  return [file.folder, ...parts].join('/');
}

/** One file of a row planned: fetched at its pin, with the size and hash to check it by, into its folder. */
async function planFile(
  deps: PlanHelperDownloadDeps,
  { id, entry }: { id: HelperId; entry: HelperEntry },
  file: EntryFile,
): Promise<HelperPlannedFile> {
  // a file of this name that is not whole in a root the engine reads first would be loaded in place of the one downloaded
  const there = await deps.folders.find(entry.kind, file.folder, file.file);
  if (there?.readOnly === true) {
    throw conflictRefusal(
      'shadowed',
      `${file.file} lies in ${there.root}, which the engine reads first, and is not the pinned file: move that copy away, then download again`,
      { id, path: file.file },
    );
  }
  const resolved = await resolveFetch(deps, id, entry, file.fetch);
  if (resolved.sha256 === undefined && resolved.gitBlob === undefined) {
    throw conflictRefusal('unverifiable', `${file.file} has no hash to check the download by`, {
      id,
    });
  }
  if (resolved.bytes <= 0) {
    throw conflictRefusal('unverifiable', `${file.file} has no known size`, { id });
  }
  const folder = folderOf(id, file, resolved.url);
  return {
    role: file.role,
    source: {
      url: resolved.url,
      bytes: resolved.bytes,
      folder,
      ...(resolved.sha256 === undefined ? {} : { sha256: resolved.sha256 }),
      ...(resolved.gitBlob === undefined ? {} : { gitBlob: resolved.gitBlob }),
    },
    origin: {
      kind: entry.kind,
      folder: file.folder,
      file: file.file,
      bytes: resolved.bytes,
      source: entry.source,
      url: resolved.url,
    },
  };
}

/**
 * Builds the planner of `helpers.download`. In order: the row must exist; one installed or in the queue answers as such; a row with a reason
 * (a drive link, an engine that cannot read it, a file that is no such model) is refused; a repo file is read at its commit now; the
 * file must come with a size and a hash or git blob id to be checked by; its name must be one a folder holds; the first writable root is taken.
 * The server does the space check.
 * @throws {AppError} `NOT_FOUND`, `CONFLICT` with `details.reason` `engine-unreadable` | `no-direct-file` | `not-a-model` | `unverifiable` | `path` | `gated` | `no-model-root` | `offline` | `rate-limited`.
 */
export function makePlanHelperDownload(deps: PlanHelperDownloadDeps): PlanHelperDownload {
  return async (id) => {
    parseHelperId(id);
    const { rows, entries } = await deps.catalog.snapshot();
    const row = rows.find((one) => one.id === id);
    const entry = entries.get(id);
    if (row === undefined || entry === undefined) {
      throw new AppError('NOT_FOUND', `No helper model ${id}`, { details: { id } });
    }
    if (row.state.state === 'present') {
      return { kind: 'present', row };
    }
    if (row.state.state !== 'missing') {
      return { kind: 'active', row };
    }
    if (row.reason !== undefined) {
      throw conflictRefusal(row.reason, `${row.name} cannot be downloaded: ${row.reason}`, {
        id,
        ...(row.detail === undefined ? {} : { detail: row.detail }),
      });
    }
    // only the files not placed: a row with one file missing fetches that one (a file in any root counts as placed)
    const absent = entryFiles(entry).filter(
      (file) => row.absent === undefined || row.absent.includes(file.role),
    );
    const files: HelperPlannedFile[] = [];
    for (const file of absent) {
      files.push(await planFile(deps, { id, entry }, file));
    }
    return {
      kind: 'ready',
      row: { ...row, state: { state: 'queued' } },
      files,
      root: writableRoot(deps.roots, id, entry.file),
    };
  };
}
