import { createHash } from 'node:crypto';

import { mapLimit, sameFileKey } from '../../hub/index.ts';
import { JUDGE_REVISION, judgeLora } from '../../loras/index.ts';
import { filesForModel, installPlan, loraFilesOf } from '../domain/files.ts';

import type { FileVerdict, LoraHubCache, VerdictCache } from './ports.ts';
import type { HubLoraFile } from '../domain/files.ts';
import type { HubDownloads, HubRepoRaw } from '../../hub/index.ts';
import type { HeaderRead } from '../../loras/index.ts';
import type { Clock } from '../../system/index.ts';
import type { HubFile, HubFileState, LoraEntry, Manifest } from '@onart/contracts';

/** The installed catalog seen from the hub: which hub files are on this PC and under what name. */
export interface InstalledView {
  /**
   * The catalog name of an installed copy of this file, if any: the same sha256, or the planned path at the same size
   * while that entry's hash is still unknown (a known, different hash is another revision: see `outdatedOf`), or a file placed
   * by hand with the same file name and size while its hash is unknown.
   */
  nameOf(repo: string, file: HubLoraFile): string | undefined;
  /**
   * The catalog name of an installed file at the planned path whose known sha256 differs from this one: the author
   * pushed a new revision under the same path. It is not `present`, and the download cannot land on top of it.
   */
  outdatedOf(repo: string, file: HubLoraFile): string | undefined;
  /** Whether the installed file `name` was placed by hand (it has no origin: the studio did not download it). */
  isByHand(name: string): boolean;
  /** Whether some catalog file is of this repo (by origin). */
  hasRepo(repo: string): boolean;
}

/** Builds the view from `loras.list` entries. */
export function makeInstalledView(entries: readonly LoraEntry[]): InstalledView {
  const bySha = new Map<string, string>();
  const byName = new Map<string, LoraEntry>();
  /** The files placed by hand whose hash is not known yet, by file name and size. */
  const byHandKey = new Map<string, string>();
  for (const entry of entries) {
    if (entry.sha256 !== null && !bySha.has(entry.sha256)) {
      bySha.set(entry.sha256, entry.name);
    }
    byName.set(entry.name.toLowerCase(), entry);
    if (entry.origin === undefined && entry.sha256 === null) {
      byHandKey.set(sameFileKey(entry.name, entry.sizeBytes), entry.name);
    }
  }
  const repos = new Set(
    entries.flatMap((entry) => (entry.origin === undefined ? [] : [entry.origin.repo])),
  );
  const plannedEntry = (repo: string, file: HubLoraFile): LoraEntry | undefined => {
    try {
      return byName.get(installPlan(repo, file.path).catalogName.toLowerCase());
    } catch {
      return undefined;
    }
  };
  return {
    nameOf: (repo, file) => {
      const named = bySha.get(file.sha256);
      if (named !== undefined) {
        return named;
      }
      const target = plannedEntry(repo, file);
      return target?.sha256 === null && target.sizeBytes === file.bytes
        ? target.name
        : byHandKey.get(sameFileKey(file.path, file.bytes));
    },
    outdatedOf: (repo, file) => {
      const target = plannedEntry(repo, file);
      return target !== undefined && target.sha256 !== null && target.sha256 !== file.sha256
        ? target.name
        : undefined;
    },
    isByHand: (name) => byName.get(name.toLowerCase())?.origin === undefined,
    hasRepo: (repo) => repos.has(repo),
  };
}

/** The most verdicts kept across restarts; the oldest go first. About 150 bytes each. */
const VERDICT_CAP = 20_000;

/** A file as a verdict is kept for it: where it lies and its LFS sha256, which is its etag (it changes with the content). */
export interface VerdictTarget {
  readonly manifest: Manifest;
  readonly repo: string;
  readonly file: { readonly path: string; readonly sha256: string };
}

/**
 * Verdicts of readable headers. A header never changes for its etag, so the list does not read, parse and judge a header
 * (about 1,700 tensor entries) on every call, nor after a restart: the verdicts are kept in the hub cache and
 * {@link VerdictMemo.ready} loads them once. A verdict is for a manifest as it was judged, so a changed manifest judges again.
 */
export interface VerdictMemo {
  /** The kept verdict of this file for this model, if its header was judged before. */
  get(target: VerdictTarget): FileVerdict | undefined;
  /** Keeps a verdict. */
  keep(target: VerdictTarget, verdict: FileVerdict): void;
  /** Loads the verdicts the cache keeps; the first call reads, every call waits for it. */
  ready(): Promise<void>;
  /** Writes the verdicts to the cache when some are new; a failed write is tried again by the next call. */
  save(): Promise<void>;
}

/** What the judging depends on, as a short key: a changed manifest or a new {@link JUDGE_REVISION} misses the old verdicts. */
const stamps = new WeakMap<Manifest, string>();
const stampOf = (manifest: Manifest): string => {
  let stamp = stamps.get(manifest);
  if (stamp === undefined) {
    stamp = createHash('sha1')
      .update(JSON.stringify([manifest.label, manifest.loras]))
      .digest('hex')
      .slice(0, 12);
    stamps.set(manifest, stamp);
  }
  return stamp;
};

const keyOf = ({ manifest, repo, file }: VerdictTarget): string =>
  [manifest.id, stampOf(manifest), JUDGE_REVISION, repo, file.path, file.sha256].join('\u0000');

/** A {@link VerdictMemo}; one per list use case, never shared across worlds. Without `store` it forgets at the end of the process. */
export function makeVerdictMemo(store?: VerdictCache, clock?: Clock): VerdictMemo {
  const kept = new Map<string, FileVerdict>();
  let loading: Promise<void> | undefined;
  let dirty = false;
  return {
    get: (target) => kept.get(keyOf(target)),
    keep: (target, verdict) => {
      kept.set(keyOf(target), verdict);
      dirty = true;
    },
    ready: () => {
      loading ??= (async () => {
        const saved = await store?.verdicts();
        for (const [key, verdict] of Object.entries(saved?.data ?? {})) {
          kept.set(key, verdict);
        }
      })();
      return loading;
    },
    save: async () => {
      if (store === undefined || clock === undefined || !dirty) {
        return;
      }
      dirty = false;
      for (const key of kept.keys()) {
        if (kept.size <= VERDICT_CAP) {
          break;
        }
        kept.delete(key);
      }
      try {
        await store.putVerdicts({ at: clock.now().getTime(), data: Object.fromEntries(kept) });
      } catch {
        // A cache that cannot be written loses nothing but the speed-up: the next save writes again.
        dirty = true;
      }
    },
  };
}

/** `judgeLora` as a {@link FileVerdict}. */
function judged(read: HeaderRead, manifest: Manifest): FileVerdict {
  const verdict = judgeLora(read, manifest);
  return verdict.reason === undefined
    ? { compatibility: verdict.compatibility }
    : { compatibility: verdict.compatibility, reason: verdict.reason };
}

/**
 * A hub file's fit for a model, from its kept verdict or its cached header; `unchecked` when neither exists. A
 * readable header's verdict is kept; an unreadable one is not, because a later read may replace it.
 */
function verdictFor(
  input: { target: VerdictTarget; headers: ReadonlyMap<string, HeaderRead> },
  memo: VerdictMemo | undefined,
): FileVerdict {
  const { target } = input;
  const kept = memo?.get(target);
  if (kept !== undefined) {
    return kept;
  }
  const read = input.headers.get(target.file.sha256);
  if (read === undefined) {
    return { compatibility: 'unchecked' };
  }
  const verdict = judged(read, target.manifest);
  if ('header' in read) {
    memo?.keep(target, verdict);
  }
  return verdict;
}

/** The state of one file on this PC: present, in the queue, or missing. */
export function stateOf(
  input: { repo: string; file: HubLoraFile },
  view: InstalledView,
  downloads: HubDownloads | undefined,
): HubFileState {
  const name = view.nameOf(input.repo, input.file);
  if (name !== undefined) {
    return { state: 'present', name, ...(view.isByHand(name) ? { byHand: true as const } : {}) };
  }
  return downloads?.stateOf(input.repo, input.file.path) ?? { state: 'missing' };
}

/**
 * The headers of a repo's files that the cache holds, by file sha256. With `memo`, files whose verdict is kept are
 * not read at all.
 */
export async function cachedHeaders(
  cache: Pick<LoraHubCache, 'header'>,
  files: readonly HubLoraFile[],
  memo?: { manifest: Manifest; repo: string; verdicts: VerdictMemo },
): Promise<Map<string, HeaderRead>> {
  const wanted =
    memo === undefined
      ? files
      : files.filter(
          (file) =>
            memo.verdicts.get({ manifest: memo.manifest, repo: memo.repo, file }) === undefined,
        );
  const found = await mapLimit(
    wanted,
    16,
    async (file) => [file.sha256, (await cache.header(file.sha256))?.data] as const,
  );
  return new Map(
    found.flatMap(([sha256, read]) => (read === undefined ? [] : [[sha256, read] as const])),
  );
}

/** What `hubFilesOf` reads. */
export interface HubFilesInput {
  /** The repo with its files' sizes and hashes. */
  repo: HubRepoRaw;
  manifest: Manifest;
  headers: ReadonlyMap<string, HeaderRead>;
  view: InstalledView;
  downloads: HubDownloads | undefined;
  /** Kept verdicts: used before `headers`, and filled from them. */
  verdicts?: VerdictMemo;
}

/** Every downloadable file of a repo that is for the model, as the contracts show it: size, hash, fit verdict and local state. */
export function hubFilesOf(input: HubFilesInput): HubFile[] {
  return filesForModel(loraFilesOf(input.repo.siblings), input.manifest).map((file) => ({
    path: file.path,
    bytes: file.bytes,
    sha256: file.sha256,
    ...verdictFor(
      { target: { manifest: input.manifest, repo: input.repo.id, file }, headers: input.headers },
      input.verdicts,
    ),
    state: stateOf({ repo: input.repo.id, file }, input.view, input.downloads),
  }));
}
