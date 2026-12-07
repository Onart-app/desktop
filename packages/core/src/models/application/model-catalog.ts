import { makeFileHasher } from './file-hasher.ts';

import type { ModelFileSpec, ModelTarget } from '../domain/targets.ts';
import type { ModelFiles, ModelHashCache, ModelRoot } from './ports.ts';

/** Why a file that was found does not count. */
export type DamageReason = 'size' | 'sha256' | 'unreadable';

/** The state of one source file over the model roots. */
export type ModelFileState =
  | { readonly state: 'missing' }
  | {
      readonly state: 'damaged';
      readonly reason: DamageReason;
      /** The root that holds the damaged file. */
      readonly root: string;
      readonly readOnly: boolean;
      readonly path: string;
    }
  | {
      readonly state: 'present';
      /** The first root that holds the file whole. */
      readonly root: string;
      /** Not ours: the file is used where it is and never written. */
      readonly readOnly: boolean;
      readonly path: string;
    };

/** A source file with its state. */
export type ModelFileStatus = ModelFileSpec & { readonly status: ModelFileState };

/** A target with every file's state; `complete` when every chosen file (a variant nobody chose does not count) is present. */
export interface ModelTargetStatus {
  readonly id: string;
  readonly kind: ModelTarget['kind'];
  readonly files: readonly ModelFileStatus[];
  readonly complete: boolean;
}

/** The model-file catalog. */
export interface ModelCatalog {
  /**
   * Each target's files over the current roots, in the roots' order. A file is `present` in the
   * first root whose copy has the right size and sha256 and that no damaged copy in an earlier
   * root shadows (the engine loads the first copy it finds), else `damaged` (the first copy
   * found), else `missing`. The size is compared first; a hash is read only for a right-sized file, once
   * per path, size and mtime (also across runs). Read-only roots are only read.
   */
  check(targets: readonly ModelTarget[]): Promise<ModelTargetStatus[]>;
  /** Forgets the hashes of files deleted for good (paths lower case with `/`), in memory and in the saved cache. */
  forget(gone: ReadonlySet<string>): Promise<void>;
  /**
   * The sha256 of `name` in `folder` (relative to a root) in the first root that holds it, read once per path, size and mtime and
   * kept across runs; `undefined` when no root holds it or it cannot be read. A hand-placed file's identity.
   */
  hashOf(folder: string, name: string): Promise<string | undefined>;
}

/** What `makeModelCatalog` needs. */
export interface ModelCatalogDeps {
  readonly files: ModelFiles;
  readonly hashes: ModelHashCache;
  /** The current roots, in search order; asked on every `check`, so a changed setting applies at once. */
  readonly roots: () => readonly ModelRoot[];
  /** Told when a file cannot be hashed (the file is then `damaged`, `unreadable`). */
  readonly onHashError?: (path: string, error: unknown) => void;
}

/** Why a right-sized file with this hash (`undefined`: unreadable) is not the one wanted. */
const damageOf = (sha256: string | undefined): DamageReason =>
  sha256 === undefined ? 'unreadable' : 'sha256';

/**
 * Builds the catalog. Calls are serialized, so two overlapping checks never hash a file twice.
 * A file that cannot be read is not retried until its size or mtime changes.
 */
export const makeModelCatalog = (deps: ModelCatalogDeps): ModelCatalog => {
  const hasher = makeFileHasher({ ...deps, onError: deps.onHashError });
  let queue: Promise<unknown> = Promise.resolve();

  /** The state of a file and the folder of the copy it names: a delete and the views name the file where it really lies. */
  const judge = async (
    spec: ModelFileSpec,
    roots: readonly ModelRoot[],
  ): Promise<Pick<ModelFileStatus, 'folder' | 'status'>> => {
    let damaged: Pick<ModelFileStatus, 'folder' | 'status'> | undefined;
    for (const root of roots) {
      const found = await deps.files.locate(root.path, spec.folder, spec.name);
      if (found === undefined) {
        continue;
      }
      const at = { root: root.path, readOnly: root.readOnly, path: found.path };
      const { folder } = found;
      if (found.sizeBytes !== spec.bytes) {
        damaged ??= { folder, status: { state: 'damaged', reason: 'size', ...at } };
        continue;
      }
      const sha256 = spec.sha256 === undefined ? undefined : await hasher.sha256Of(found);
      if (spec.sha256 === undefined || sha256 === spec.sha256) {
        // ComfyUI loads the first copy it finds, so a damaged copy in an earlier root shadows this one.
        return damaged ?? { folder, status: { state: 'present', ...at } };
      }
      damaged ??= { folder, status: { state: 'damaged', reason: damageOf(sha256), ...at } };
    }
    return damaged ?? { folder: spec.folder, status: { state: 'missing' } };
  };

  const run = async (targets: readonly ModelTarget[]): Promise<ModelTargetStatus[]> => {
    const roots = deps.roots();
    const result: ModelTargetStatus[] = [];
    for (const target of targets) {
      const files: ModelFileStatus[] = [];
      for (const spec of target.files) {
        files.push({ ...spec, ...(await judge(spec, roots)) });
      }
      const complete = files.every(
        (file) => file.variant?.chosen === false || file.status.state === 'present',
      );
      result.push({ id: target.id, kind: target.kind, files, complete });
    }
    await hasher.flush();
    return result;
  };

  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work);
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    check: (targets) => serial(() => run(targets)),
    forget: (gone) => serial(() => hasher.forget(gone)),
    hashOf: (folder, name) =>
      serial(async () => {
        for (const root of deps.roots()) {
          const found = await deps.files.locate(root.path, folder, name);
          if (found !== undefined) {
            const sha256 = await hasher.sha256Of(found);
            await hasher.flush();
            return sha256;
          }
        }
        return undefined;
      }),
  };
};
