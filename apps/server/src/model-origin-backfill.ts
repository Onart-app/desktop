import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import { placeOfInstall } from '@onart/core';

import type { WiredLocalModels } from './local-models.ts';
import type { ModelFilesRoutes } from './model-files.ts';
import type { InstalledCheckpoint, ModelOriginStore, ModelRoot } from '@onart/core';
import type { Logger } from 'pino';

/** What {@link recordEarlierInstalls} reads and writes. */
export interface EarlierInstallsDeps {
  /** The records of the checkpoints installed from Hugging Face: what the studio itself knows it installed. */
  readonly installs: () => readonly InstalledCheckpoint[];
  readonly origins: ModelOriginStore;
  readonly roots: () => readonly ModelRoot[];
}

/**
 * {@link recordEarlierInstalls} over the studio's services, started at the studio's start off the request path; a failure is logged and
 * never fatal. Nothing without records of installed checkpoints.
 */
export function recordEarlierInstallsOf(
  localModels: Pick<WiredLocalModels, 'installs'> | undefined,
  modelFiles: Pick<ModelFilesRoutes, 'origins' | 'roots'>,
  log: Pick<Logger, 'warn'>,
): void {
  if (localModels === undefined) return;
  void recordEarlierInstalls({
    installs: () => localModels.installs(),
    origins: modelFiles.origins,
    roots: () => modelFiles.roots(),
  }).catch((error: unknown) => {
    log.warn({ err: error }, 'cannot record the earlier installed checkpoints');
  });
}

/** Whether a file of `bytes` bytes lies at `path` in one of the roots the studio writes. */
const heldIn = async (
  roots: readonly ModelRoot[],
  path: string,
  bytes: number,
): Promise<boolean> => {
  for (const root of roots.filter((one) => !one.readOnly)) {
    const found = await stat(join(root.path, ...path.split('/'))).catch(() => undefined);
    if (found?.isFile() === true && found.size === bytes) return true;
  }
  return false;
};

/**
 * Gives the files of checkpoints installed before the record of downloads existed their row: the studio's own install record names the
 * file (its path and the sha256 its download was verified against), and the file stands there with the recorded size. A file no install
 * record names is never recorded, and no hash match is taken for a proof. Safe to run at every start: a row that stands is left.
 * @returns how many rows it wrote.
 */
export async function recordEarlierInstalls(deps: EarlierInstallsDeps): Promise<number> {
  const known = new Set(
    deps.origins.all().map((one) => `${one.sha256}\u0000${one.path.toLowerCase()}`),
  );
  let written = 0;
  for (const { record } of deps.installs()) {
    const place = placeOfInstall(record);
    if (place === undefined) continue;
    const path = `${place.folder}/${place.file.split('\\').pop() ?? ''}`;
    if (known.has(`${record.sha256}\u0000${path.toLowerCase()}`)) continue;
    if (await heldIn(deps.roots(), path, record.bytes)) {
      deps.origins.put({ sha256: record.sha256, path, bytes: record.bytes });
      written += 1;
    }
  }
  return written;
}
