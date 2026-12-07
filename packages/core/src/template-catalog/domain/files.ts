/**
 * Files, variants and collisions: each model file a template names is resolved on Hugging Face to a pinned
 * commit URL with bytes and the LFS sha256 (redirects of renamed repos followed; a gated repo refused), offered with the sibling
 * files of its folder that differ only by a quant suffix, and put in a folder that cannot shadow another entry's file of the same
 * name. Pure planning over an injected `lookup`; the real lookup is infra's `makeHfClient`.
 */
import { BLACKWELL_COMPUTE_CAP } from '@onart/contracts';

/** One repo as the importer reads it: its canonical id, the commit and every file with size and sha256 (LFS files only). */
export interface RepoView {
  readonly id: string;
  readonly sha: string;
  readonly gated: boolean;
  /** The repo's Hugging Face tags (`license:apache-2.0` among them), when the lookup keeps them. */
  readonly tags?: readonly string[];
  /** The `license` of the model card, when it has one. */
  readonly license?: string;
  readonly files: readonly {
    readonly path: string;
    readonly bytes?: number;
    readonly sha256?: string;
  }[];
}

/** A file on Hugging Face pinned at a commit. */
export interface PinnedFile {
  readonly repo: string;
  readonly path: string;
  readonly name: string;
  readonly url: string;
  readonly bytes: number;
  readonly sha256: string;
}

const HF_URL =
  /^https:\/\/huggingface\.co\/([\w.-]+\/[\w.-]+)\/resolve\/([^/]+)\/([^?#]+)(?:\?.*)?$/;

/** Why a file cannot be planned. */
export class FileRefusal extends Error {
  readonly code: 'foreign-url' | 'gated' | 'file-missing' | 'no-hash' | 'ambiguous-repo';

  constructor(code: FileRefusal['code'], message: string) {
    super(message);
    this.code = code;
  }
}

/** The repo, commit (or branch) and path a template URL names. A URL off `huggingface.co` is refused. */
export function parseTemplateUrl(url: string): { repo: string; revision: string; path: string } {
  const match = HF_URL.exec(url);
  if (match === null) {
    throw new FileRefusal('foreign-url', `${url} is not a huggingface.co resolve URL`);
  }
  return {
    repo: match[1] ?? '',
    revision: match[2] ?? '',
    path: decodeURIComponent(match[3] ?? ''),
  };
}

/** The last segment of a repo path. */
export const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** The folder part of a repo path (`''` at the root). */
const dirName = (path: string): string =>
  path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';

/** Pins a file of a repo view at its commit; refuses a gated repo, a missing file and a file with no sha256. */
export function pinFile(view: RepoView, path: string): PinnedFile {
  if (view.gated) {
    throw new FileRefusal('gated', `${view.id} is gated: an anonymous download fails`);
  }
  const found = view.files.find((file) => file.path === path);
  if (found === undefined) {
    throw new FileRefusal('file-missing', `${path} is not in ${view.id}`);
  }
  if (found.bytes === undefined || found.sha256 === undefined) {
    throw new FileRefusal('no-hash', `${path} in ${view.id} has no LFS size and sha256`);
  }
  return {
    repo: view.id,
    path,
    name: baseName(path),
    url: `https://huggingface.co/${view.id}/resolve/${view.sha}/${encodeURI(path)}`,
    bytes: found.bytes,
    sha256: found.sha256,
  };
}

/** The 4-bit float formats: they need a Blackwell card. */
const FP4_FILE = /(?:^|[_-])(?:nv)?fp4(?:[_.-]|$)/i;

/** The lowest compute capability a file needs by its name (`undefined`: any card runs it). */
export const minComputeCapOf = (name: string): number | undefined =>
  FP4_FILE.test(name) ? BLACKWELL_COMPUTE_CAP : undefined;

/**
 * The quant suffix tokens a file name may end in. The 4-bit float formats (`fp4`, `nvfp4`) are offered as siblings too: they carry
 * {@link minComputeCapOf}, and the model's file list marks the file a card cannot run.
 */
const QUANT_TOKENS = [
  ...['bf16', 'fp16', 'fp32', 'fp8', 'fp8mixed', 'fp4', 'nvfp4', 'int8', 'int4', 'w4a8'],
  ...['e4m3fn', 'e5m2', 'scaled', 'mixed', 'convrot'],
];
const PRECISION_TOKENS = [
  ...['bf16', 'fp16', 'fp32', 'fp8', 'fp8mixed', 'fp4', 'nvfp4', 'int8', 'int4', 'w4a8'],
];

/** A file name split into the model's own part and its quant suffix (`z_image_turbo_int8_convrot` → `z_image_turbo` + `int8_convrot`). */
export function splitQuant(name: string): { base: string; quant: string } {
  const stem = name.replace(/\.[^.]+$/, '');
  const parts = stem.split(/[_-]/);
  let cut = parts.length;
  while (cut > 1 && QUANT_TOKENS.includes((parts[cut - 1] ?? '').toLowerCase())) {
    cut -= 1;
  }
  const quant = parts.slice(cut).map((token) => token.toLowerCase());
  if (!quant.some((token) => PRECISION_TOKENS.includes(token))) {
    return { base: stem, quant: '' };
  }
  const base = stem.slice(0, parts.slice(0, cut).join('_').length);
  return { base, quant: quant.join('_') };
}

/**
 * The sibling files of `file` (same repo, same folder, `.safetensors`) that differ from it only by a quant suffix. The sibling
 * must carry a quant suffix itself: `flux1-schnell.safetensors` beside the checkpoint `flux1-schnell-fp8.safetensors` is another
 * kind of file (the diffusion weights alone), not a quant of it.
 */
export function quantSiblings(view: RepoView, file: PinnedFile): PinnedFile[] {
  const own = splitQuant(file.name).base;
  return view.files
    .filter(
      (one) =>
        dirName(one.path) === dirName(file.path) &&
        one.path !== file.path &&
        one.path.endsWith('.safetensors') &&
        splitQuant(baseName(one.path)).base === own &&
        splitQuant(baseName(one.path)).quant !== '',
    )
    .flatMap((one) => {
      try {
        return [pinFile(view, one.path)];
      } catch {
        return []; // a sibling with no LFS hash is not offered
      }
    });
}

/** A variant id and label for a file: from its quant suffix, else the override of the review data, else `base`. */
export function variantName(
  name: string,
  override?: { id: string; label: string },
): { id: string; label: string } {
  if (override !== undefined) {
    return override;
  }
  const { quant } = splitQuant(name);
  if (quant === '') {
    return { id: 'base', label: 'Base' };
  }
  const label = quant.replaceAll('_', ' ').toUpperCase();
  const first = quant.split('_')[0] ?? quant;
  return { id: quant, label: label.length <= 12 ? label : first.toUpperCase() };
}

/** A file another entry or manifest already places in a model folder. */
export interface KnownFile {
  /** The ComfyUI folder (`vae`, `diffusion_models`, …), without a collision sub-folder. */
  readonly folder: string;
  readonly name: string;
  readonly sha256: string;
  /** Who places it (`qwen-image-2.1`, an entry id, `postprocess`): shown in a refusal. */
  readonly owner: string;
}

/**
 * The sub-folder a role's files need so they cannot shadow (or be shadowed by) another file of the same name and another sha256
 * `<owner>__<repo>` of the file's repo when any file of the role collides, else none. Comparison ignores case, as
 * Windows does.
 */
export function collisionFolder(
  folder: string,
  files: readonly PinnedFile[],
  known: readonly KnownFile[],
): string | undefined {
  const clash = files.some((file) =>
    known.some(
      (other) =>
        other.folder.toLowerCase() === folder.toLowerCase() &&
        other.name.toLowerCase() === file.name.toLowerCase() &&
        other.sha256 !== file.sha256,
    ),
  );
  const repo = files[0]?.repo;
  return clash && repo !== undefined ? repo.replace('/', '__') : undefined;
}
