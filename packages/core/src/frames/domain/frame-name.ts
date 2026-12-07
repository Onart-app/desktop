import { POSTPROCESS_KINDS } from '@onart/contracts';

import type { PostProcessKind, UpscaleSize } from '@onart/contracts';

/** The short model name in file names: the manifest's `short`, else the id without punctuation. */
export const modelShortName = (manifest: {
  readonly id: string;
  readonly short?: string | undefined;
}): string => manifest.short ?? manifest.id.replaceAll(/[^a-z0-9]/g, '');

/** `<topic>_<model>_<profile>_s<seed>`, e.g. `red-scarf_qwen21_sketch_s201`. */
export const frameBaseName = (
  topic: string,
  short: string,
  profile: string,
  seed: number,
): string => `${topic}_${short}_${profile}_s${String(seed)}`;

/** The `n`-th candidate of a name: the name itself, then `_v2`, `_v3`, … */
const candidate = (base: string, n: number): string => (n <= 1 ? base : `${base}_v${String(n)}`);

/** How many `_vN` suffixes are tried before giving up (a thread never has this many clashes). */
const MAX_VERSIONS = 10_000;

/**
 * The first free name among `base`, `base_v2`, `base_v3`, …: a clash appends a version and
 * never overwrites. `taken` says whether a name is already used.
 * @throws {Error} when 10 000 names are taken: a bug, not a user error.
 */
export const pickFreeName = async (
  base: string,
  taken: (name: string) => boolean | Promise<boolean>,
): Promise<string> => {
  for (let n = 1; n <= MAX_VERSIONS; n += 1) {
    const name = candidate(base, n);
    if (!(await taken(name))) {
      return name;
    }
  }
  throw new Error(`no free file name for ${base} after ${String(MAX_VERSIONS)} tries`);
};

/** Joins Windows path parts with `\`, without doubled separators at the seams. */
export const joinWindows = (root: string, ...parts: string[]): string =>
  [root, ...parts]
    .map((part, index) => {
      const slashed = part.replaceAll('/', '\\');
      return index === 0 ? slashed.replace(/\\+$/, '') : slashed.replaceAll(/^\\+|\\+$/g, '');
    })
    .join('\\');

/** Appended to a source's file name by each post-processing procedure: `red-scarf_qwen21_s201` → `red-scarf_qwen21_s201_2048`. */
const POSTPROCESS_SUFFIX: Readonly<Record<PostProcessKind, string>> = {
  'upscale-2048': '2048',
  // an `upscale` names its size (`upscaleSuffix`), never this word
  upscale: 'up',
  cutout: 'cutout',
  restore: 'clean',
  whiten: 'white',
};

/** The procedure `mode` names (a post-processed child's `mode` is its procedure), or undefined for any other mode. */
export const postProcessKindOf = (mode: string): PostProcessKind | undefined =>
  POSTPROCESS_KINDS.find((kind) => kind === mode);

/** The base file name of a child of the source named `sourceName`: the name plus the procedure's suffix, so lineage reads from the name. */
export const childName = (sourceName: string, kind: PostProcessKind, suffix?: string): string =>
  `${sourceName}_${suffix ?? POSTPROCESS_SUFFIX[kind]}`;

/** The suffix of an `upscale` child: `x2`, `x4` for a whole factor, else the long side the picture ends at (`4096`). */
export const upscaleSuffix = (
  size: UpscaleSize | undefined,
  target: { readonly width: number; readonly height: number },
): string =>
  size !== undefined && 'scale' in size && Number.isInteger(size.scale)
    ? `x${String(size.scale)}`
    : String(Math.max(target.width, target.height));

/**
 * The base file name of a post-processed child: the source's own file name (without folders and its image extension: an
 * imported source may be a JPEG or WebP) plus the procedure's suffix.
 * `E:\out\red-scarf\red-scarf_qwen21_s201_v2.png` → `red-scarf_qwen21_s201_v2_2048`.
 */
export const childBaseName = (
  sourceImagePath: string,
  kind: PostProcessKind,
  suffix?: string,
): string => {
  const file = sourceImagePath.split(/[\\/]/).at(-1) ?? sourceImagePath;
  return childName(file.replace(/\.(?:png|jpe?g|webp)$/i, ''), kind, suffix);
};

/** A trailing `_copy` or `_copy_vN` of a duplicate's name: what a copy of a copy strips before it appends its own. */
const COPY_SUFFIX = /_copy(?:_v\d+)?$/;

/**
 * The base file name a copy of the frame named `base` starts from: `_copy` appended after any earlier copy suffix is stripped, so
 * a copy of a copy never reads `_copy_copy` and the name stays ASCII. A clash is `pickFreeName`'s: `_copy_v2`, `_copy_v3`…
 * `red-scarf_qwen21_s201` → `red-scarf_qwen21_s201_copy`; `red-scarf_qwen21_s201_copy_v2` → `red-scarf_qwen21_s201_copy`.
 */
export const copyName = (base: string): string => `${base.replace(COPY_SUFFIX, '')}_copy`;

/** A trailing `_crop` or `_crop_vN` of a crop's name: what a crop of a crop strips before it appends its own. */
const CROP_SUFFIX = /_crop(?:_v\d+)?$/;

/**
 * The base file name a crop of the frame named `base` starts from: `_crop` appended after any earlier crop suffix is stripped. A
 * clash is `pickFreeName`'s: `_crop_v2`, `_crop_v3`…
 * `red-scarf_qwen21_s201` → `red-scarf_qwen21_s201_crop`.
 */
export const cropName = (base: string): string => `${base.replace(CROP_SUFFIX, '')}_crop`;
