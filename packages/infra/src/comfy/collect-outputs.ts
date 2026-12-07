import { stat } from 'node:fs/promises';
import { join, relative, isAbsolute } from 'node:path';

import { AppError } from '@onart/contracts';

import { outputFiles } from './comfy-messages.ts';

import type { OutputImage } from './comfy-messages.ts';
import type { EngineOutputFile } from '@onart/core';

/**
 * ComfyUI's folders under the studio's `<data>\engine` (launch.py): saved files in
 * `output\`, previews in `tmp\temp\` (ComfyUI appends `temp` to `--temp-directory`).
 */
const FOLDERS = { output: 'output', temp: join('tmp', 'temp') } as const;

const isFolder = (type: string): type is keyof typeof FOLDERS =>
  type === 'output' || type === 'temp';

/** Where a reported file lies: under its folder, else undefined (an `input` echo, or a name that climbs out of its folder). */
export const engineFilePath = (
  engineDir: string,
  file: OutputImage,
): { readonly path: string; readonly folder: keyof typeof FOLDERS } | undefined => {
  if (!isFolder(file.type)) {
    return undefined;
  }
  const folder = join(engineDir, FOLDERS[file.type]);
  const path = join(folder, file.subfolder, file.filename);
  const inside = relative(folder, path);
  return inside === '' || inside.startsWith('..') || isAbsolute(inside)
    ? undefined
    : { path, folder: file.type };
};

/**
 * Turns each output node's UI output into files on disk (inputs echoed back are skipped).
 * A file must lie inside its folder and exist, else `ENGINE_FAILED` (kind `other`).
 */
export const collectOutputs = async (
  outputs: Iterable<[string, unknown]>,
  engineDir: string,
): Promise<EngineOutputFile[]> => {
  const files: EngineOutputFile[] = [];
  for (const [node, output] of outputs) {
    for (const file of outputFiles(output)) {
      if (!isFolder(file.type)) {
        continue; // an input echoed back
      }
      const placed = engineFilePath(engineDir, file);
      const exists =
        placed !== undefined &&
        (await stat(placed.path).then(
          (info) => info.isFile(),
          () => false,
        ));
      if (placed === undefined || !exists) {
        throw new AppError(
          'ENGINE_FAILED',
          `the engine reported ${file.filename}, but it is not in its ${file.type} folder`,
          {
            details: { kind: 'other', node },
          },
        );
      }
      files.push({ node, path: placed.path, folder: placed.folder });
    }
  }
  return files;
};
