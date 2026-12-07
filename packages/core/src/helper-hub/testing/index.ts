import { AppError } from '@onart/contracts';

import { HELPER_KIND_TABLE } from '../domain/kinds.ts';

import type { HubRepoRaw } from '../../hub/index.ts';
import type {
  HelperCache,
  HelperFolders,
  HelperHubClient,
  HelperOrigin,
  HelperOriginStore,
  HelperWebClient,
} from '../application/ports.ts';
import type { HelperEntry, LocalHelperFile } from '../domain/entry.ts';
import type { GitTreeRaw, OpenModelRaw } from '../domain/sources.ts';

// The helper-hub module's fakes: in-memory ports for the catalog, answering from tables a test fills.

/** A `HelperCache` in a map the test can read. */
export const makeMemoryHelperCache = (): HelperCache & {
  readonly lists: Map<string, { at: number; data: readonly HelperEntry[] }>;
} => {
  const lists = new Map<string, { at: number; data: readonly HelperEntry[] }>();
  return {
    lists,
    list: (key) => Promise.resolve(lists.get(key)),
    putList: (key, record) => {
      lists.set(key, record);
      return Promise.resolve();
    },
  };
};

/** A `HelperOriginStore` in a map keyed by sha256. */
export const makeMemoryHelperOrigins = (
  rows: readonly HelperOrigin[] = [],
): HelperOriginStore & { readonly rows: Map<string, HelperOrigin> } => {
  const map = new Map(rows.map((row) => [row.sha256, row]));
  return {
    rows: map,
    all: () => [...map.values()],
    put: (origin) => {
      map.set(origin.sha256, origin);
    },
    remove: (sha256) => {
      map.delete(sha256);
    },
  };
};

/**
 * `HelperFolders` over lists the test changes: the files a scan would find (`files`, of the kinds' folders) and the files lying in other
 * folders that a `find` reaches (`beside`, each with its `folder`).
 */
export const makeFakeHelperFolders = (
  files: LocalHelperFile[] = [],
): HelperFolders & { readonly files: LocalHelperFile[]; readonly beside: LocalHelperFile[] } => {
  const beside: LocalHelperFile[] = [];
  return {
    files,
    beside,
    list: (kind) => Promise.resolve(files.filter((file) => file.kind === kind)),
    find: (kind, folder, file) =>
      Promise.resolve(
        [...files.filter((one) => HELPER_KIND_TABLE[one.kind].folder === folder), ...beside].find(
          (one) =>
            (one.folder ?? HELPER_KIND_TABLE[one.kind].folder) === folder &&
            one.file.toLowerCase() === file.toLowerCase(),
        ),
      ),
  };
};

/** What the fake Hugging Face side knows: the repos of `repo()`, the list of `listModels()` and the headers by path. */
export interface FakeHelperHubTables {
  readonly repos: Record<string, HubRepoRaw>;
  readonly listed?: readonly HubRepoRaw[];
  readonly headers?: Readonly<Record<string, unknown>>;
}

/** A `HelperHubClient` answering from tables; an id it does not know is `http` 404. The calls it served are in `calls`. */
export const makeFakeHelperHub = (
  tables: FakeHelperHubTables,
): HelperHubClient & { readonly calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    repo: (id) => {
      calls.push(`repo:${id}`);
      const repo = tables.repos[id];
      return repo === undefined
        ? Promise.reject(
            new AppError('INTERNAL', 'not found', { details: { reason: 'http', status: 404 } }),
          )
        : Promise.resolve(repo);
    },
    readme: () => Promise.resolve(null),
    rate: () => ({}),
    listModels: (query) => {
      calls.push(`list:${query.filter ?? query.author ?? query.search ?? ''}`);
      return Promise.resolve({ repos: [...(tables.listed ?? [])] });
    },
    header: (id, _revision, path) => {
      calls.push(`header:${id}/${path}`);
      return Promise.resolve(tables.headers?.[`${id}/${path}`] ?? {});
    },
  };
};

/** A `HelperWebClient` answering with the models and the tree it is given, or failing with `offline` while `down` is set. */
export const makeFakeHelperWeb = (
  models: readonly OpenModelRaw[],
  tree: GitTreeRaw,
): HelperWebClient & { down: boolean } => {
  const web = {
    down: false,
    openModelDb: () =>
      web.down
        ? Promise.reject(new AppError('INTERNAL', 'offline', { details: { reason: 'offline' } }))
        : Promise.resolve(models),
    githubTree: () => Promise.resolve(tree),
  };
  return web;
};
