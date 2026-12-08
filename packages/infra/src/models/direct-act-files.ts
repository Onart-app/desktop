import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { makeDiskProbe } from '../disk/disk-probe.ts';

import { makeModelDownloader } from './model-downloader.ts';

import type { ModelDownloaderDeps } from './model-downloader.ts';
import type { ActFileLanded, ActFiles } from '@onart/core';

/**
 * An act's file source for a process that runs with no studio (the engine install's command line): the same downloader as the studio's
 * chain (node:https, `.part` resume, size and sha256 checked), one file after another, with no rows to show. A studio never uses it: its
 * acts get their files through the chain. With `discard`, a stopped or failed file leaves no `.part`.
 */
export const makeDirectActFiles = (deps: Partial<ModelDownloaderDeps> = {}): ActFiles => {
  const downloader = makeModelDownloader({ ...deps, disk: deps.disk ?? makeDiskProbe() });
  return {
    fetch: async ({ files, folder, signal, onProgress, discard = false }) => {
      await mkdir(folder, { recursive: true });
      const landed: ActFileLanded[] = [];
      try {
        for (const [index, file] of files.entries()) {
          const got = await downloader.download({
            source: {
              url: file.url,
              bytes: file.bytes,
              sha256: file.sha256,
              folder: '',
              file: file.name,
            },
            root: folder,
            headers: file.headers,
            ...(signal === undefined ? {} : { signal }),
            onProgress: (progress) => onProgress?.(index, progress),
          });
          landed.push({ path: got.path, bytes: got.bytes, sha256: got.sha256 });
        }
      } catch (error) {
        if (discard) {
          await Promise.all(
            files.map((file) => rm(join(folder, `${file.name}.part`), { force: true })),
          );
        }
        throw error;
      }
      return landed;
    },
  };
};
