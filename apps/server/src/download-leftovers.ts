import { makeDownloadLeftovers } from '@onart/core';
import { makePartFiles } from '@onart/infra';

import { makeSplitSetFiles } from './split-set-files.ts';

import type { DownloadLeftovers, LlmCatalog, ModelTarget } from '@onart/core';

/**
 * The leftovers of the download root `root`: the `.part` files of the catalogs' files and, with the assistant's catalog (`llmCatalog`), the finished
 * parts of a split GGUF download that failed.
 */
export const leftoversOf = (
  llmCatalog: Pick<LlmCatalog, 'files'> | undefined,
  root: () => string | undefined,
  targets: () => ModelTarget[],
  label: (target: string) => string | undefined,
): DownloadLeftovers =>
  makeDownloadLeftovers({
    parts: makePartFiles(),
    ...(llmCatalog === undefined ? {} : { sets: makeSplitSetFiles(llmCatalog) }),
    root,
    targets,
    label,
  });
