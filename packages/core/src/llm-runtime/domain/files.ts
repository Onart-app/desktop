// Reading names and folders of model files: the installed list reads them, and `llm-hub` classifies the files
// of a repo with the same rules, imported from here — this module is the lower one.

/** The part of a path after its last `/` or `\`. */
export function baseName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
}

/** The folder part of a model id (`hf/unsloth/x/y.gguf` → `hf/unsloth/x`; `y.gguf` → `''`). */
export function folderOf(id: string): string {
  const cut = id.lastIndexOf('/');
  return cut < 0 ? '' : id.slice(0, cut);
}

const withoutExtension = (name: string): string => name.replace(/\.gguf$/i, '');

/** A vision projector: `mmproj` anywhere in the file name (prefix or suffix: `…-BF16-mmproj.gguf`). */
export function isProjectorFile(path: string): boolean {
  return /mmproj/i.test(baseName(path));
}

const SPLIT_SUFFIX = /-\d{5}-of-\d{5}$/i;

/** One part of a split model (`…-00001-of-00003.gguf`). */
export function isSplitFile(path: string): boolean {
  return SPLIT_SUFFIX.test(withoutExtension(path));
}

/**
 * Where a split model's parts are: every part of one model has the same `base` (path without the `-00001-of-00003` suffix and the
 * extension, folders kept), counts as one of `count`, and `index` is its place, from 1.
 */
export interface SplitPart {
  readonly base: string;
  readonly index: number;
  readonly count: number;
}

/** The place of a file among the parts of a split model, or `undefined` for a file that is not a part. */
export function splitPartOf(path: string): SplitPart | undefined {
  const found = /^(.*)-(\d{5})-of-(\d{5})$/i.exec(withoutExtension(path));
  const [, base, index, count] = found ?? [];
  return base === undefined || index === undefined || count === undefined
    ? undefined
    : { base: base.toLowerCase(), index: Number(index), count: Number(count) };
}

/** The path of the first part of the split model that `path` is a part of (`…-00003-of-00005.gguf` → `…-00001-of-00005.gguf`), the letters kept; `undefined` for a file that is no part. */
export function firstPartOf(path: string): string | undefined {
  return isSplitFile(path)
    ? path.replace(/-\d{5}-of-(\d{5})(\.gguf)?$/i, '-00001-of-$1$2')
    : undefined;
}

/** A part of a split model that is not the first: it has no row of its own, the first part stands for the model. */
export function isLaterSplitPart(path: string): boolean {
  return (splitPartOf(path)?.index ?? 1) > 1;
}

/**
 * The files of the split model whose first part is `id`, in order, picked from `known` (ids with `/`), and whether every part of
 * the count its name promises is there. `undefined` when `id` is no part of a split model. llama-server is given the first part
 * and finds the rest beside it.
 */
export function splitSetOf(
  id: string,
  known: Iterable<string>,
): { readonly ids: string[]; readonly whole: boolean } | undefined {
  const first = splitPartOf(id);
  if (first?.index !== 1) {
    return undefined;
  }
  const byIndex = new Map<number, string>();
  for (const other of known) {
    const part = splitPartOf(other);
    if (part?.base === first.base && part.count === first.count) {
      byIndex.set(part.index, other);
    }
  }
  const ids = [...byIndex.entries()].sort(([a], [b]) => a - b).map(([, one]) => one);
  const whole = Array.from({ length: first.count }, (_, at) => at + 1).every((at) =>
    byIndex.has(at),
  );
  return { ids, whole };
}

const QUANT = /^(?:[IT]?Q\d\w*|BF16|F16|F32|MXFP4(?:_MOE)?)$/i;

/** Whether a name segment is a quant label: `Q6_K`, `IQ4_XS`, `BF16`, `F16`, `F32`, `MXFP4` (an Unsloth `UD-` prefix is a segment of its own). */
export function isQuantName(segment: string): boolean {
  return QUANT.test(segment);
}

/**
 * The quant label of a model file: the stem's last `-` segment (`Qwen3.5-4B-Q6_K.gguf` → `Q6_K`), keeping an Unsloth
 * `UD-` prefix (`gemma-4-E4B-it-UD-Q4_K_XL.gguf` → `UD-Q4_K_XL`). A stem whose last segment is not a quant gives `''`.
 */
export function quantOf(path: string): string {
  const parts = withoutExtension(baseName(path)).split('-');
  const last = parts[parts.length - 1] ?? '';
  const before = parts[parts.length - 2];
  if (before?.toUpperCase() === 'UD' && isQuantName(last)) {
    return `UD-${last}`;
  }
  return isQuantName(last) ? last : '';
}

/** A model's display name when nothing better is known: the file name without `.gguf`. */
export function stemOf(path: string): string {
  return withoutExtension(baseName(path));
}

/** The file name without `.gguf` and without a split suffix: the stem every part of a split model shares. */
export function unsplitStem(path: string): string {
  return stemOf(path).replace(SPLIT_SUFFIX, '');
}

/**
 * The model name of a Hugging Face repo id, as a row shows it: no owner and no `-GGUF`
 * (`unsloth/Qwen3.5-4B-GGUF` → `Qwen3.5-4B`).
 */
export function repoModelName(repo: string): string {
  return baseName(repo.replaceAll('\\', '/')).replace(/-GGUF$/i, '');
}

const PROJECTOR_ORDER = ['F16', 'BF16', 'Q8_0', 'F32'].map(
  (quant) => new RegExp(`(?:^|[^A-Z0-9])${quant}$`),
);

/** How early a projector is preferred: F16 first, then BF16, Q8_0, F32, then anything else. */
export function projectorRank(path: string): number {
  const name = withoutExtension(baseName(path)).toUpperCase();
  const found = PROJECTOR_ORDER.findIndex((pattern) => pattern.test(name));
  return found < 0 ? PROJECTOR_ORDER.length : found;
}

/** A file as pairing sees it. */
export interface PairFile {
  /** The path under the root's `llm` folder, forward slashes. */
  readonly id: string;
  readonly sha256?: string | undefined;
}

/**
 * The projector that goes with `model`: the one picked for it (`picked`, a file name: the one beside the model first, else wherever it
 * lies; ignored while no such file is here), else the one its origin recorded (`pairSha256`, wherever it lies), else a projector
 * of the same folder, F16 first, then by name. `undefined` when there is none: a text-only model.
 */
export function pairProjector<T extends PairFile>(
  model: PairFile,
  projectors: readonly T[],
  pairSha256?: string,
  picked?: string,
): T | undefined {
  const folder = folderOf(model.id).toLowerCase();
  const named = projectors.filter(
    (item) => baseName(item.id).toLowerCase() === picked?.toLowerCase(),
  );
  const chosen = named.find((item) => folderOf(item.id).toLowerCase() === folder) ?? named[0];
  if (chosen !== undefined) {
    return chosen;
  }
  if (pairSha256 !== undefined) {
    const recorded = projectors.find((item) => item.sha256 === pairSha256);
    if (recorded !== undefined) {
      return recorded;
    }
  }
  return projectors
    .filter((item) => folderOf(item.id).toLowerCase() === folder)
    .sort((a, b) => projectorRank(a.id) - projectorRank(b.id) || a.id.localeCompare(b.id))[0];
}
