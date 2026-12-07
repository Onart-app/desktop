import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { imageCandidates, makeThumbIndex } from '@onart/core';

import { headerCacheFile } from './cache-record.ts';
import { makeHubCacheFiles } from './hub-cache-files.ts';
import { makeLlmCacheFiles } from './llm-cache-files.ts';

/** Which catalog's cache holds a repo's record: «LoRA» (`<hub>`), «LLM» (`<hub>/llm`) or «Дифузія» (`<hub>/diffusion`). */
export type HubCacheKind = 'lora' | 'llm' | 'diffusion';

/** What the studio forgets of a catalog when the files it downloaded are deleted for good. */
export interface HubForgetter {
  /** Removes the cached GGUF / safetensors / diffusion header facts of these file hashes, in the three caches. */
  dropHeaders(sha256s: readonly string[]): Promise<void>;
  /** Removes the originals and previews of the pictures a repo's cached card shows (and those of `revision`'s card). */
  dropPictures(kind: HubCacheKind, repo: string, revision?: string): Promise<void>;
}

/**
 * The disposable caches under `<data>/cache/hub` seen from the delete: header facts by file hash and card pictures by repo.
 * Everything here is a cache — a file that is already gone, or a repo never cached, is no error.
 */
export function makeHubForgetter(hubDir: string): HubForgetter {
  const repoRecord = (kind: HubCacheKind, repo: string) =>
    kind === 'llm'
      ? makeLlmCacheFiles(join(hubDir, 'llm')).repo(repo)
      : makeHubCacheFiles(kind === 'lora' ? hubDir : join(hubDir, 'diffusion')).repo(repo);
  const images = join(hubDir, 'images');

  const dropKey = async (key: string): Promise<void> => {
    for (const folder of ['originals', 'previews']) {
      const names = await readdir(join(images, folder)).catch(() => [] as string[]);
      await Promise.all(
        names
          .filter((name) => name.startsWith(`${key}.`) || name.startsWith(`${key}_`))
          .map((name) => rm(join(images, folder, name), { force: true })),
      );
    }
  };

  return {
    dropHeaders: async (sha256s) => {
      for (const dir of [hubDir, join(hubDir, 'llm'), join(hubDir, 'diffusion')]) {
        const files = sha256s.flatMap((sha) => headerCacheFile(dir, sha) ?? []);
        await Promise.all(files.map((file) => rm(file, { force: true })));
      }
    },
    dropPictures: async (kind, repo, revision) => {
      const cached = (await repoRecord(kind, repo))?.data.repo;
      if (cached === undefined) {
        return;
      }
      const index = makeThumbIndex();
      const revisions = new Set([cached.sha, revision].filter((one) => one !== undefined));
      const keys = [...revisions].flatMap((rev) =>
        imageCandidates({
          widget: cached.widget,
          siblings: cached.siblings,
          repo,
          revision: rev,
        }).map((candidate) => index.register(candidate.url)),
      );
      await Promise.all([...new Set(keys)].map(dropKey));
    },
  };
}
