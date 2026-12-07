import { fitTier, LOCAL_READ_REV, roleVariant } from '@onart/contracts';

import { isShardName, judgeLocal, reasonOf } from '../../template-catalog/index.ts';
import { hasModelFileByName, isDiffusersRepo, modelFiles } from './hub-repo.ts';
import { diffusionNeedMb } from './need.ts';

import type { DownloadableFile, HubRepoRaw } from '../../hub/index.ts';
import type { FamilyContext, LocalJudgement } from '../../template-catalog/index.ts';
import type { MemoryBudget } from './catalog-row.ts';
import type {
  DiffusionCause,
  DiffusionHubFile,
  DiffusionHubRefusal,
  DiffusionHubState,
  FitTier,
  LocalFolder,
  LocalRead,
  TemplateEntry,
} from '@onart/contracts';

// What the studio makes of a Hugging Face repo: each model file judged by the rules of a file of his own (its header read,
// its family, whether it runs), and the repo's verdict from its files. Pure.

/** How many of a repo's files, the biggest first, have their headers read for the list's verdict. */
const HEADER_FILES = 3;

/** The files whose headers are read for a repo's verdict: its biggest model files that are no shard (a shard is told by its name). */
export const headerTargets = (
  repo: Pick<HubRepoRaw, 'siblings'>,
  minBytes?: number,
): DownloadableFile[] =>
  modelFiles(repo, minBytes)
    .filter((file) => !isShardName(file.path))
    .slice(0, HEADER_FILES);

/** A file of a repo judged: what its header said, and what the rules of his own files make of it. */
export interface HubFileVerdict {
  readonly file: DownloadableFile;
  /** `pending` while the header is not read. */
  readonly state: DiffusionHubFile['state'];
  /** The judgement; absent while `pending`. */
  readonly judgement?: LocalJudgement;
  readonly reason?: string;
  /** With `reason`: the same reason as a code. */
  readonly cause?: DiffusionCause;
  readonly refusal?: DiffusionHubRefusal;
  /** The folder the file's loader reads it from (a whole file's `checkpoints`, a bare part's `diffusion_models`). */
  readonly folder?: LocalFolder;
  /** With `runs`: what the file and the family's other files take on the GPU, in MiB, and the bytes of the whole set. */
  readonly needMb?: number;
  readonly setBytes?: number;
}

/** The read of a shard: it is told by its name, never opened. */
const SHARD_READ: LocalRead = { kind: 'unreadable', rev: LOCAL_READ_REV };

/**
 * The folders a file is tried in, in order: a bare file in `diffusion_models`, then in `checkpoints` (a bare-shaped file whose signature a
 * checkpoint entry names runs there); anything else in `checkpoints`. The first that gives a model wins.
 */
const foldersOf = (read: LocalRead): readonly [LocalFolder, ...LocalFolder[]] =>
  read.shape === 'bare' ? ['diffusion_models', 'checkpoints'] : ['checkpoints'];

/** A file judged as if it lay in `folder`. */
interface Tried {
  readonly judgement: LocalJudgement;
  readonly folder: LocalFolder;
}

/** The judgement of a file in the first folder that runs it, else the first folder's refusal. */
function judgedIn(
  id: string,
  file: DownloadableFile,
  read: LocalRead,
  family: FamilyContext,
): Tried {
  const attempt = (folder: LocalFolder): Tried => ({
    folder,
    judgement: judgeLocal(
      {
        id,
        folder,
        file: file.path.replaceAll('/', '\\'),
        bytes: file.bytes,
        sha256: file.sha256,
        read,
      },
      family,
    ),
  });
  const [first, ...others] = foldersOf(read);
  const primary = attempt(first);
  return primary.judgement.entry !== undefined
    ? primary
    : (others.map(attempt).find(({ judgement }) => judgement.entry !== undefined) ?? primary);
}

/** Whether a refusal leaves the file's family to the user's choice: the header was not read as a family's, or only its key names matched. */
const choosable = (judgement: LocalJudgement): boolean =>
  judgement.candidates.length > 0 &&
  (judgement.cause?.code === 'unread' || judgement.similar !== undefined);

/** The memory a model needs on the GPU with this entry's default files, and the bytes of every file it loads. */
function setOf(entry: TemplateEntry): { needMb: number; setBytes: number } {
  const { manifest } = entry;
  const roles = Object.keys(manifest.sources ?? {});
  return {
    needMb: diffusionNeedMb(manifest, {}),
    setBytes: roles.reduce((sum, role) => sum + roleVariant(manifest, role).bytes, 0),
  };
}

/**
 * One file judged by `judgeLocal`: `read` is what its header said (`undefined`: not read yet, so `pending`; a shard is told by its
 * name). It `runs` when a family's graph or the generic one takes it, may be chosen a family when its header was not read as one, else it is
 * `refused` with the reason of the rules.
 */
function judgeHubFile(
  id: string,
  file: DownloadableFile,
  read: LocalRead | undefined,
  family: FamilyContext,
): HubFileVerdict {
  const header = isShardName(file.path) ? SHARD_READ : read;
  if (header === undefined) {
    return { file, state: 'pending' };
  }
  const { judgement, folder } = judgedIn(id, file, header, family);
  if (judgement.entry !== undefined) {
    return { file, state: 'runs', judgement, folder, ...setOf(judgement.entry) };
  }
  const { text, cause } =
    judgement.cause === undefined
      ? reasonOf('unread')
      : { text: judgement.reason ?? '', cause: judgement.cause };
  return {
    file,
    state: choosable(judgement) ? 'choose' : 'refused',
    judgement,
    folder,
    reason: text,
    cause,
    ...(judgement.refusal === undefined ? {} : { refusal: judgement.refusal }),
  };
}

/** The repo's read as its files make it. */
export interface HubRepoView {
  readonly state: DiffusionHubState;
  /** Every model file of the repo, the biggest first. */
  readonly files: readonly HubFileVerdict[];
  /** The file the repo stands for: with `runs`, the one the PC's memory picks; with `choose`, the biggest to choose a family for. */
  readonly main?: HubFileVerdict;
  /** How many files run. */
  readonly runnable: number;
  /** With `refused`: why, and of what kind. */
  readonly reason?: string;
  readonly cause?: DiffusionCause;
  readonly refusal?: DiffusionHubRefusal;
}

/** Whether a file with this need fits the GPU alone; every file does while the GPU has not been read. */
const fitsGpu = (file: HubFileVerdict, budget: MemoryBudget): boolean =>
  budget.gpuTotalMb === null ||
  fitTier({ needMb: file.needMb, gpuTotalMb: budget.gpuTotalMb, ramTotalMb: null }) === 'full';

/**
 * The file a repo stands for among those that run, as the variant pick does for a catalog model: the biggest that fits the GPU, else the
 * smallest (ties by path, so a pick never moves between two reads).
 */
function pickMain(
  runs: readonly HubFileVerdict[],
  budget: MemoryBudget,
): HubFileVerdict | undefined {
  const bySize = runs.toSorted(
    (a, b) => a.file.bytes - b.file.bytes || a.file.path.localeCompare(b.file.path),
  );
  return bySize.findLast((file) => fitsGpu(file, budget)) ?? bySize[0];
}

/** The repo that has no model file to read: made of Diffusers folders, or holding nothing the engine reads. */
function withoutFiles(repo: Pick<HubRepoRaw, 'siblings'>): HubRepoView {
  const diffusers = isDiffusersRepo(repo);
  const { text, cause } = reasonOf(diffusers ? 'diffusers' : 'no-file');
  return {
    state: 'refused',
    files: [],
    runnable: 0,
    reason: text,
    cause,
    refusal: diffusers ? 'diffusers' : 'file',
  };
}

/**
 * How the repo reads from its files. `read` gives a file's header where it is known; the files whose header is not known and that are not among
 * {@link headerTargets} are left out of the verdict (they are shown on the page as they are read). A repo with a file that runs `runs`, else
 * one with a file to choose a family for `choose`, else one with a header still to read `pending`, else it is `refused` with the reason of its biggest file.
 * `detail` is the repo with its files' sizes and hashes; without it the names alone say whether it can have a model at all.
 */
export function viewHubRepo(input: {
  readonly id: string;
  readonly repo: Pick<HubRepoRaw, 'siblings'>;
  readonly detailed: boolean;
  readonly read: (file: DownloadableFile) => LocalRead | undefined;
  readonly family: FamilyContext;
  readonly budget: MemoryBudget;
}): HubRepoView {
  const { id, repo, family, budget } = input;
  if (!input.detailed) {
    return hasModelFileByName(repo)
      ? { state: 'pending', files: [], runnable: 0 }
      : withoutFiles(repo);
  }
  const candidates = modelFiles(repo, family.minModelBytes);
  if (candidates.length === 0) {
    return withoutFiles(repo);
  }
  const files = candidates.map((file) => judgeHubFile(id, file, input.read(file), family));
  const targets = new Set(headerTargets(repo, family.minModelBytes).map((file) => file.path));
  const considered = files.filter((one) => one.state !== 'pending' || targets.has(one.file.path));
  const runs = considered.filter((one) => one.state === 'runs');
  const chosen = considered.find((one) => one.state === 'choose');
  const base = { files, runnable: runs.length };
  if (runs.length > 0) {
    return { ...base, state: 'runs', ...mainOf(pickMain(runs, budget)) };
  }
  if (chosen !== undefined) {
    return { ...base, state: 'choose', main: chosen };
  }
  if (considered.some((one) => one.state === 'pending')) {
    return { ...base, state: 'pending' };
  }
  const first = considered[0];
  return {
    ...base,
    state: 'refused',
    ...whyOf(first),
  };
}

/** The reason, its code and its kind that a refused file gives its repo. */
const whyOf = (
  file: HubFileVerdict | undefined,
): Pick<HubRepoView, 'reason' | 'cause' | 'refusal'> => ({
  ...(file?.reason === undefined ? {} : { reason: file.reason }),
  ...(file?.cause === undefined ? {} : { cause: file.cause }),
  ...(file?.refusal === undefined ? {} : { refusal: file.refusal }),
});

const mainOf = (main: HubFileVerdict | undefined): { main?: HubFileVerdict } =>
  main === undefined ? {} : { main };

/** How a file that runs fits a PC: the one judgement of the studio over the memory the file's set needs. */
export const fitOfFile = (file: HubFileVerdict, budget: MemoryBudget): FitTier | undefined =>
  file.needMb === undefined
    ? undefined
    : fitTier({
        needMb: file.needMb,
        gpuTotalMb: budget.gpuTotalMb,
        ramTotalMb: budget.ramTotalMb,
      });
