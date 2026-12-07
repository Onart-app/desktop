import { dirname } from 'node:path';

import { AppError, holdsOwnWeights } from '@onart/contracts';

import type { ModelTargetFiles } from '@onart/contracts';

/**
 * The folder of a model's main weights file: the own weights (a diffusion or checkpoint file, not a shared
 * encoder or VAE, `holdsOwnWeights`) that are whole on disk, the chosen variant's before any other. `NOT_FOUND` when none is here.
 */
export function mainWeightsFolder(
  target: Pick<ModelTargetFiles, 'id' | 'files' | 'roles'>,
): string {
  const here = target.files.flatMap((file) =>
    file.status.state === 'present' && holdsOwnWeights(target.roles, file.role)
      ? [{ path: file.status.path, chosen: file.variant?.chosen !== false }]
      : [],
  );
  const found = here.find((one) => one.chosen) ?? here[0];
  if (found === undefined) {
    throw new AppError('NOT_FOUND', `Model ${target.id} is not installed`, {
      details: { id: target.id },
    });
  }
  return dirname(found.path);
}
