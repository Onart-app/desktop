/**
 * The model files already placed in the model folders, read from the repo: every adapter manifest, every
 * entry's manifest and the post-processing list. The planning rules are core's (`knownFiles`); this reads the files.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { knownFiles } from '../../packages/core/src/template-catalog/index.ts';
import { readSeed } from './write.ts';
import { POSTPROCESS_MODELS } from '../../packages/infra/src/comfy/postprocess-models.ts';

import type {
  KnownFile,
  OwnedManifest,
  SourcesJson,
} from '../../packages/core/src/template-catalog/index.ts';

const readJson = async (file: string): Promise<unknown> =>
  JSON.parse(await readFile(file, 'utf8')) as unknown;

/**
 * Every file the repo's manifests place, except those of the entry `exceptId` (the one being re-imported): the hand adapters'
 * `manifest.json`, the entries' manifests and `POSTPROCESS_MODELS`.
 */
export async function loadKnown(repoDir: string, exceptId?: string): Promise<KnownFile[]> {
  const manifests: OwnedManifest[] = [];
  for (const adapter of await readdir(join(repoDir, 'adapters'), { withFileTypes: true })) {
    if (!adapter.isDirectory()) {
      continue;
    }
    const manifest = (await readJson(
      join(repoDir, 'adapters', adapter.name, 'manifest.json'),
    ).catch(() => undefined)) as SourcesJson | undefined;
    if (manifest !== undefined) {
      manifests.push({ manifest, owner: adapter.name });
    }
  }
  for (const { entry } of (await readSeed(repoDir)).entries) {
    manifests.push({ manifest: entry.manifest, owner: entry.manifest.id });
  }
  const postprocess = POSTPROCESS_MODELS.map((model) => ({
    folder: model.source.folder,
    name: model.file,
    sha256: model.source.sha256,
    owner: 'postprocess',
  }));
  return knownFiles(manifests, postprocess, exceptId);
}
