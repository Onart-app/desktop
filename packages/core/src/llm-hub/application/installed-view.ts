import { sameFileKey } from '../../hub/index.ts';
import { folderOf, isLaterSplitPart, pairProjector } from '../../llm-runtime/index.ts';
import { installPlan } from '../domain/files.ts';

import type { LlmInstalledFile } from './ports.ts';

/**
 * A hub file as the view asks about it: where it lives in the repo, how big it is and its LFS sha256. A quant split in parts
 * lists them in `parts` (it is on this PC only when every part is, and `outdatedOf` looks at each).
 */
export interface HubFileRef {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly parts?:
    | readonly { readonly path: string; readonly bytes: number; readonly sha256: string }[]
    | undefined;
}

/** The models on this PC seen from the hub: which hub files are installed and under what id. */
export interface LlmInstalledView {
  /**
   * The installed id of a copy of this file, if any: the same sha256, or the planned id at the same size while that
   * file's hash is still unknown (a known, different hash is another revision: see `outdatedOf`), or a file placed by hand
   * with the same file name and size while its hash is unknown.
   */
  nameOf(repo: string, file: HubFileRef): string | undefined;
  /** The parts of a split quant that are not on this PC (`file` itself when it is whole and missing; none when it is present). */
  missingOf(repo: string, file: HubFileRef): HubFileRef[];
  /**
   * The installed id at this file's planned id that is not this file: its known sha256 differs, or (hash still unknown)
   * its size does. The author pushed a new revision under the same path (of any part of a split quant): the download goes beside it
   * and takes its place once it is verified.
   */
  outdatedOf(repo: string, file: HubFileRef): string | undefined;
  /** Whether the installed file `id` was placed by hand (it has no origin repo: the studio did not download it). */
  isByHand(id: string): boolean;
  /** Whether some installed file is of this repo (by origin, or by living in the repo's own folder). */
  hasRepo(repo: string): boolean;
  /** Whether a projector (`mmproj`) is installed in the folder `dir` (an `InstallPlan.dir`). */
  hasProjectorIn(dir: string): boolean;
  /** The file names of the installed quants that pair the projector `id`: the models that lose their sight when it goes. */
  quantsOf(id: string): string[];
}

/** The planned id of a hub file, or `undefined` when its path is one the studio would refuse. */
function plannedId(repo: string, path: string): string | undefined {
  try {
    return installPlan(repo, path).id;
  } catch {
    return undefined;
  }
}

/** The folder of an installed id, lower-cased. */
const dirOf = (id: string): string => folderOf(id).toLowerCase();

/** Builds the view from the models on this PC. */
export function makeLlmInstalledView(files: readonly LlmInstalledFile[]): LlmInstalledView {
  const bySha = new Map<string, string>();
  const byId = new Map<string, LlmInstalledFile>();
  /** The files placed by hand whose hash is not known yet, by name and size. */
  const byHandKey = new Map<string, string>();
  for (const file of files) {
    if (file.sha256 !== undefined && !bySha.has(file.sha256)) {
      bySha.set(file.sha256, file.id);
    }
    byId.set(file.id.toLowerCase(), file);
    if (file.repo === undefined && file.sha256 === undefined) {
      byHandKey.set(sameFileKey(file.id, file.bytes), file.id);
    }
  }
  const repos = new Set(
    files.flatMap((file) => (file.repo === undefined ? [] : [file.repo.toLowerCase()])),
  );
  const folders = new Set(files.map((file) => dirOf(file.id)));
  const projectors = files.filter((file) => file.projector === true);
  const planned = (repo: string, path: string): LlmInstalledFile | undefined => {
    const id = plannedId(repo, path);
    return id === undefined ? undefined : byId.get(id.toLowerCase());
  };
  const nameOfOne = (repo: string, file: HubFileRef): string | undefined => {
    const named = bySha.get(file.sha256);
    if (named !== undefined) {
      return named;
    }
    const target = planned(repo, file.path);
    return target !== undefined && target.sha256 === undefined && target.bytes === file.bytes
      ? target.id
      : byHandKey.get(sameFileKey(file.path, file.bytes));
  };
  const outdatedOfOne = (repo: string, file: HubFileRef): string | undefined => {
    const target = planned(repo, file.path);
    if (target === undefined) {
      return undefined;
    }
    const differs =
      target.sha256 === undefined ? target.bytes !== file.bytes : target.sha256 !== file.sha256;
    return differs ? target.id : undefined;
  };
  const partsOf = (file: HubFileRef): readonly HubFileRef[] => file.parts ?? [file];
  return {
    nameOf: (repo, file) => {
      const names = partsOf(file).map((part) => nameOfOne(repo, part));
      return names.every((name) => name !== undefined) ? names[0] : undefined;
    },
    missingOf: (repo, file) => partsOf(file).filter((part) => nameOfOne(repo, part) === undefined),
    outdatedOf: (repo, file) =>
      partsOf(file)
        .map((part) => outdatedOfOne(repo, part))
        .find((installed) => installed !== undefined),
    isByHand: (id) => byId.get(id.toLowerCase())?.repo === undefined,
    hasRepo: (repo) => {
      const lower = repo.toLowerCase();
      const own = `hf/${lower}`;
      return (
        repos.has(lower) || [...folders].some((dir) => dir === own || dir.startsWith(`${own}/`))
      );
    },
    hasProjectorIn: (dir) =>
      files.some((file) => dirOf(file.id) === dir.toLowerCase() && file.projector === true),
    quantsOf: (id) =>
      files
        .filter(
          (file) =>
            file.projector !== true &&
            !isLaterSplitPart(file.id) &&
            pairProjector(file, projectors, file.pairSha256, file.picked)?.id === id,
        )
        .map((file) => file.id.slice(file.id.lastIndexOf('/') + 1)),
  };
}
