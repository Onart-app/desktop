import { civitaiBasesOf } from '@onart/contracts';

import { downloadableFiles, installPlace } from '../../hub/index.ts';

import type { DownloadableFile, HubSiblingRaw } from '../../hub/index.ts';
import type { Manifest } from '@onart/contracts';

/** A `.safetensors` file of a repo that can be downloaded: it has a size and an LFS sha256. */
export type HubLoraFile = DownloadableFile;

const EXTENSION = '.safetensors';

/**
 * The files of a repo the studio can offer: `.safetensors`, not hidden, with a size above zero and an LFS sha256
 * (the hub kit's rule). Anything else (a README, a GGUF, a file the API gave without a hash) is not one.
 */
export function loraFilesOf(siblings: readonly HubSiblingRaw[]): HubLoraFile[] {
  return downloadableFiles(siblings, EXTENSION);
}

/**
 * The files of a repo that are for this model: a Hugging Face file always (its repo was listed under the model's base), a Civitai
 * file when its version's base model is one of the model's Civitai base names.
 */
export function filesForModel(files: readonly HubLoraFile[], manifest: Manifest): HubLoraFile[] {
  const bases = civitaiBasesOf(manifest.loras?.hub).map((base) => base.toLowerCase());
  return files.filter((file) => file.base === undefined || bases.includes(file.base.toLowerCase()));
}

/** How many `.safetensors` files the list call shows for a repo (no sizes yet). */
export function safetensorsCount(siblings: readonly HubSiblingRaw[]): number {
  return siblings.filter((sibling) => sibling.path.toLowerCase().endsWith(EXTENSION)).length;
}

/** Where a downloaded file goes and what the catalog calls it. */
export interface InstallPlan {
  /** Relative to a model root, `/` separators: `loras/hf/<owner>/<repo>[/<dirs>]`. */
  readonly folder: string;
  /** The file name as saved (the URL's last segment, decoded). */
  readonly name: string;
  /** The name `loras.list` will show: the folder below `loras` plus the name, `\` separators. */
  readonly catalogName: string;
}

/**
 * Where a file of a repo is saved: `loras/hf/<owner>/<repo>/<dirs of the path>` under a model root, and the catalog
 * name that follows.
 * @throws {AppError} `CONFLICT` with `details.reason: 'path'` when the path is not a safe `.safetensors` path (the hub kit's rule).
 */
export function installPlan(repo: string, path: string): InstallPlan {
  const { dir, name } = installPlace(repo, path, EXTENSION);
  return {
    folder: `loras/${dir}`,
    name,
    catalogName: [...dir.split('/'), name].join('\\'),
  };
}
