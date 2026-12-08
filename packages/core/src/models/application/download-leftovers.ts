import { AppError } from '@onart/contracts';

import {
  HUB_CATALOGS,
  hubFilePlace,
  hubPartOf,
  hubPartsFolder,
  splitLeftoversOf,
} from '../domain/leftovers.ts';

import type { DownloadFileRef, DownloadLeftover } from '@onart/contracts';
import type { SplitLeftover } from '../domain/leftovers.ts';
import type { ModelTarget } from '../domain/targets.ts';
import type { PartFiles, SplitSetFiles } from './ports.ts';

/** What {@link makeDownloadLeftovers} reads. */
interface DownloadLeftoversDeps {
  readonly parts: PartFiles;
  /** The finished GGUF files of the download root, for the parts of a split download that never became a model; without it only `.part` files are listed. */
  readonly sets?: SplitSetFiles;
  /** The studio's own download root, now: the first writable model root; `undefined` when none is writable. */
  readonly root: () => string | undefined;
  /** Every file the catalogs can download (all variants), read at each use so a hot-swapped adapter shows. */
  readonly targets: () => readonly ModelTarget[];
  /** The name a model has in `models.list`; `undefined` for a post-processing model, which the SPA names itself. */
  readonly label: (target: string) => string | undefined;
}

/** The leftovers of unfinished downloads in the studio's download root. */
export interface DownloadLeftovers {
  /**
   * Every `.part` of a file the catalogs download that lies in the download root with bytes in it, whatever is running now (the
   * caller leaves out what is queued or failed). A model's file is found by the place its source names; a LoRA or a GGUF by its
   * place below `loras/hf` or `llm/hf`, when that is exactly where its download would save it. After them, the finished parts of
   * each split GGUF set that is not whole, one row a set (see {@link splitLeftoversOf}).
   */
  list(): Promise<DownloadLeftover[]>;
  /**
   * Deletes the `.part` of one file, or the finished parts of one split set (a `set` ref), and answers the bytes it held. Only the
   * studio's own files in its download root: the place comes from the catalogs and the origins, never from the caller's path, and a set takes
   * only its own parts.
   * `beforeRemove` runs right before the delete, after the size is read, and throws to refuse: a download queued in that gap
   * keeps its files.
   * @throws {AppError} `NOT_FOUND` when the file or set has no leftover.
   */
  remove(file: StudioFileRef, beforeRemove?: () => void): Promise<number>;
}

/** A file of the model and the Hugging Face catalogs: the helper models' `.part` files are the helper hub's (`makeHelperLeftovers`). */
type StudioFileRef = Exclude<DownloadFileRef, { catalog: 'helpers' }>;

/** The ref of a split set, as `models.deleteLeftover` names it. */
type SetRef = Extract<StudioFileRef, { set: true }>;

/** Where a file's `.part` lies, below the download root. */
interface Place {
  readonly folder: string;
  readonly name: string;
}

const noLeftover = (file: StudioFileRef): AppError =>
  new AppError('NOT_FOUND', 'There is no leftover download of this file', {
    details: { reason: 'no-leftover', ...file },
  });

/** The place of a file's `.part`, or `undefined` for a file the catalogs do not download. */
const placeOf = (targets: readonly ModelTarget[], file: StudioFileRef): Place | undefined => {
  if (file.catalog !== 'models') {
    // an act's file (the update's, an engine's) leaves no leftover of a catalog: its act owns its work folder
    return 'repo' in file ? hubFilePlace(file.catalog, file.repo, file.path) : undefined;
  }
  return targets
    .find((target) => target.id === file.target)
    ?.files.find((spec) => spec.role === file.role && spec.variant?.id === file.variant);
};

/** A place as one comparable key (letter case does not tell two files apart on Windows). */
const placeKey = ({ folder, name }: Place): string => `${folder}/${name}`.toLowerCase();

/** The model files in the download root that have a `.part` with bytes in it. */
const modelLeftovers = async (
  deps: DownloadLeftoversDeps,
  root: string,
): Promise<DownloadLeftover[]> => {
  const seen = new Set<string>();
  const wanted = deps.targets().flatMap((target) =>
    target.files.flatMap((spec) => {
      const key = placeKey(spec);
      if (seen.has(key)) {
        return []; // a file two models share has one `.part`
      }
      seen.add(key);
      return [{ target, spec }];
    }),
  );
  const found = await Promise.all(
    wanted.map(async ({ target, spec }): Promise<DownloadLeftover[]> => {
      const size = await deps.parts.size(root, spec.folder, spec.name);
      const modelName = target.kind === 'model' ? deps.label(target.id) : undefined;
      return size === undefined || size === 0
        ? []
        : [
            {
              catalog: 'models',
              target: target.id,
              role: spec.role,
              ...(spec.variant && { variant: spec.variant.id }),
              ...(modelName !== undefined && { modelName }),
              name: spec.name,
              received: size,
              total: spec.bytes,
            },
          ];
    }),
  );
  return found.flat();
};

/** The LoRA and GGUF `.part` files below the hub folders of the download root that sit where their download would save them. */
const hubLeftovers = async (
  deps: DownloadLeftoversDeps,
  root: string,
): Promise<DownloadLeftover[]> => {
  const found = await Promise.all(
    HUB_CATALOGS.map(async (catalog): Promise<DownloadLeftover[]> =>
      (await deps.parts.scan(root, hubPartsFolder(catalog))).flatMap(({ path, sizeBytes }) => {
        const part = hubPartOf(catalog, path);
        return part === undefined || sizeBytes === 0
          ? []
          : [
              {
                catalog,
                repo: part.repo,
                path: part.path,
                name: part.catalogName,
                received: sizeBytes,
              },
            ];
      }),
    ),
  );
  return found.flat();
};

/** The split sets of the download root that are not whole, as {@link splitLeftoversOf} finds them. */
const splitSets = async (deps: DownloadLeftoversDeps, root: string): Promise<SplitLeftover[]> =>
  deps.sets === undefined ? [] : splitLeftoversOf(await deps.sets.list(root));

/** The split sets as leftover rows: the parts present, their bytes and how many the set has. */
const splitLeftovers = async (
  deps: DownloadLeftoversDeps,
  root: string,
): Promise<DownloadLeftover[]> =>
  (await splitSets(deps, root)).map((set) => ({
    catalog: 'llm',
    repo: set.repo,
    path: set.path,
    set: true,
    name: set.name,
    received: set.parts.reduce((sum, part) => sum + part.bytes, 0),
    parts: set.parts.length,
    of: set.of,
  }));

/** Deletes the finished parts of the set `ref` names (only the ones the studio's download wrote) and answers their bytes. */
async function removeSet(
  deps: DownloadLeftoversDeps,
  ref: SetRef,
  beforeRemove: (() => void) | undefined,
): Promise<number> {
  const root = deps.root();
  const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
  const set =
    root === undefined
      ? undefined
      : (await splitSets(deps, root)).find(
          (one) => same(one.repo, ref.repo) && same(one.path, ref.path),
        );
  if (root === undefined || deps.sets === undefined || set === undefined) {
    throw noLeftover(ref);
  }
  beforeRemove?.();
  let removed = 0;
  for (const part of set.parts) {
    if (await deps.sets.remove(root, part.folder, part.name)) {
      removed += part.bytes;
    }
  }
  if (removed === 0) {
    throw noLeftover(ref); // gone between the look and the delete
  }
  return removed;
}

/**
 * The leftovers of unfinished downloads: a cancelled download keeps its `.part` so a later download resumes
 * it, and nothing sweeps it; a split download that failed keeps the parts it finished, which are no model. This lists them, so the
 * studio shows what lies on disk, and deletes one on request.
 */
export const makeDownloadLeftovers = (deps: DownloadLeftoversDeps): DownloadLeftovers => ({
  list: async () => {
    const root = deps.root();
    if (root === undefined) {
      return [];
    }
    return [
      ...(await modelLeftovers(deps, root)),
      ...(await hubLeftovers(deps, root)),
      ...(await splitLeftovers(deps, root)),
    ];
  },
  remove: async (file, beforeRemove) => {
    if ('set' in file) {
      return removeSet(deps, file, beforeRemove);
    }
    const root = deps.root();
    const place = placeOf(deps.targets(), file);
    const size =
      root === undefined || place === undefined
        ? undefined
        : await deps.parts.size(root, place.folder, place.name);
    if (root === undefined || place === undefined || size === undefined) {
      throw noLeftover(file);
    }
    beforeRemove?.();
    if (!(await deps.parts.remove(root, place.folder, place.name))) {
      throw noLeftover(file); // gone between the look and the delete
    }
    return size;
  },
});
