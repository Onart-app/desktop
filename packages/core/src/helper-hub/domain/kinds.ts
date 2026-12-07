import { HELPER_KINDS, NOBG_ARCHITECTURE, PREVIEW_DECODER } from '@onart/contracts';

import type { HelperKind, HelperRunner } from '@onart/contracts';

/** One file a runner reads: the name its graph gives it, the folder under a model root the engine reads it from and the extensions that count. */
interface RunnerRole {
  readonly role: string;
  readonly folder: string;
  readonly extensions: readonly string[];
}

/** What a runner reads and does: its files by role (the first is the row's primary file) and whether its upscale takes the degrid step. */
interface RunnerSpec {
  readonly roles: readonly [RunnerRole, ...RunnerRole[]];
  readonly degrid: boolean;
}

const SPANDREL_EXTENSIONS = ['.pth', '.pt', '.safetensors', '.ckpt'] as const;
const WEIGHT_EXTENSIONS = ['.pth', '.safetensors'] as const;

/** The role of a runner that reads one file. */
const PRIMARY_ROLE = 'model';

/** A runner of one file in `folder`. */
const oneFile = (folder: string, extensions: readonly string[], degrid = false): RunnerSpec => ({
  roles: [{ role: PRIMARY_ROLE, folder, extensions }],
  degrid,
});

/**
 * The runners, one table: the files each reads (role, folder, extensions) and whether it degrids. The one owner of where a helper
 * file lives; the kinds below take their folder from the runner their files run on.
 */
export const HELPER_RUNNER_TABLE: Readonly<Record<HelperRunner, RunnerSpec>> = {
  upscale: oneFile('upscale_models', SPANDREL_EXTENSIONS, true),
  birefnet: oneFile('background_removal', WEIGHT_EXTENSIONS),
  inspyrenet: oneFile('background_removal', WEIGHT_EXTENSIONS),
  nobg: oneFile('background_removal', WEIGHT_EXTENSIONS),
  seedvr2: {
    roles: [
      { role: 'diffusion', folder: 'diffusion_models', extensions: ['.safetensors'] },
      { role: 'vae', folder: 'vae', extensions: ['.safetensors'] },
    ],
    degrid: false,
  },
  previewer: oneFile('vae_approx', WEIGHT_EXTENSIONS),
};

/** The folder under a model root a runner's primary file lies in. */
export const primaryFolderOf = (runner: HelperRunner): string =>
  HELPER_RUNNER_TABLE[runner].roles[0].folder;

/** Whether an upscale on `runner` takes the degrid step (and so keys it). */
export const takesDegrid = (runner: HelperRunner): boolean => HELPER_RUNNER_TABLE[runner].degrid;

/** One kind of helper model: where its files live, which files count, who reads its pick (the target `models.files` answers). */
export interface HelperKindSpec {
  readonly kind: HelperKind;
  /** The folder under a model root the engine reads the kind's files from. */
  readonly folder: string;
  /** The extensions of the kind's weight files, lower case with the dot. */
  readonly extensions: readonly string[];
  /** The `models.files` target that answers this kind's pick: the procedure's id, or {@link PREVIEW_DECODER}. */
  readonly target: 'upscale-2048' | 'cutout' | 'restore' | typeof PREVIEW_DECODER;
  /**
   * The runner of a file of this kind, by its name and, where the name cannot tell, its architecture (a cut-out's `ckpt_*.pth` is
   * InSPyReNet's, a file of the nobg architecture is nobg's, every other file a stock BiRefNet's).
   */
  readonly runnerOf: (file: string, architecture?: string) => HelperRunner;
  /**
   * Set where the kind reads the folder of another kind (a restorer's file lies among the upscalers'): the folder is scanned once, as that
   * kind, and a file lands here only when a list's entry says so (`kindLocalFiles`); any other file stays the other kind's.
   */
  readonly sharesFolderWith?: HelperKind;
}

/** The checkpoints `transparent-background` names `ckpt_<mode>.pth`: the only files our `OnartCutout` node reads. */
const INSPYRENET_FILE = /(?:^|\/)ckpt_[\w-]+\.pth$/i;

/** The folder and extensions of a kind's own files: those of the runner its files run on by name. */
const ownFiles = (runner: HelperRunner) => ({
  folder: primaryFolderOf(runner),
  extensions: HELPER_RUNNER_TABLE[runner].roles[0].extensions,
});

/** The kinds, one table: folder and extensions (the runner table's), the target of the pick and the runner. */
export const HELPER_KIND_TABLE: Readonly<Record<HelperKind, HelperKindSpec>> = {
  upscaler: {
    kind: 'upscaler',
    ...ownFiles('upscale'),
    target: 'upscale-2048',
    runnerOf: () => 'upscale',
  },
  restorer: {
    kind: 'restorer',
    ...ownFiles('upscale'),
    target: 'restore',
    runnerOf: () => 'upscale',
    sharesFolderWith: 'upscaler',
  },
  cutout: {
    kind: 'cutout',
    ...ownFiles('birefnet'),
    target: 'cutout',
    runnerOf: (file, architecture) =>
      INSPYRENET_FILE.test(file)
        ? 'inspyrenet'
        : architecture === NOBG_ARCHITECTURE
          ? 'nobg'
          : 'birefnet',
  },
  'preview-decoder': {
    kind: 'preview-decoder',
    ...ownFiles('previewer'),
    target: PREVIEW_DECODER,
    runnerOf: () => 'previewer',
  },
};

/**
 * The runner of a file of `kind`: the one its entry names (a model of several files), else the kind's rule by the file's name and
 * architecture.
 */
export const runnerOfFile = (
  kind: HelperKind,
  file: string,
  named: HelperRunner | undefined,
  architecture?: string,
): HelperRunner => named ?? HELPER_KIND_TABLE[kind].runnerOf(file, architecture);

/** Whether the primary file of `runner` lies in the folder of `kind`'s own files (every runner of one file does). */
export const isOwnFolder = (kind: HelperKind, runner: HelperRunner): boolean =>
  primaryFolderOf(runner) === HELPER_KIND_TABLE[kind].folder;

/**
 * Why a file of `kind` can be neither picked nor run, by its name alone: an InSPyReNet checkpoint below the folder's top
 * (`subfolder`: the cut-out node reads its checkpoint by name at the folder's top, so the picked file would never be the one that
 * runs). `undefined` for a file that can. `file` is under the kind's folder, either separator between segments.
 */
export const pickRefusal = (kind: HelperKind, file: string): 'subfolder' | undefined => {
  const name = file.replaceAll('\\', '/');
  return HELPER_KIND_TABLE[kind].runnerOf(name) === 'inspyrenet' && name.includes('/')
    ? 'subfolder'
    : undefined;
};

/** The kinds in the order the list shows them: the short lists first, so a long one buries nothing. */
export const KIND_ORDER: readonly HelperKind[] = HELPER_KINDS;

/** Whether `file` is a weight file of `kind` (by its extension). */
export const isKindFile = (kind: HelperKind, file: string): boolean =>
  HELPER_KIND_TABLE[kind].extensions.some((extension) => file.toLowerCase().endsWith(extension));

/** The kind that reads the `models.files` target `id` (`upscale-2048`, `cutout`, `restore`, `preview-decoder`), or `undefined`. */
export const kindOfTarget = (id: string): HelperKind | undefined =>
  KIND_ORDER.find((kind) => HELPER_KIND_TABLE[kind].target === id);

/** The kinds whose folder is scanned: each folder once, as the kind that owns it (a kind that shares another's folder is not scanned). */
export const SCANNED_KINDS: readonly HelperKind[] = KIND_ORDER.filter(
  (kind) => HELPER_KIND_TABLE[kind].sharesFolderWith === undefined,
);

/** The kinds that share the folder of `kind`: the ones a file found there may belong to. */
export const kindsSharing = (kind: HelperKind): HelperKind[] =>
  KIND_ORDER.filter((other) => HELPER_KIND_TABLE[other].sharesFolderWith === kind);
