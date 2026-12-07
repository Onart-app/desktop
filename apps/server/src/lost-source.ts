import { AppError } from '@onart/contracts';
import { conflictRefusal } from '@onart/core';

import type { ModelFileSpec, ModelTarget } from '@onart/core';

/**
 * The refusal for a file `models.download` finds no pinned source for. A post-processing model's file with none is a helper model's
 * picked file or the file beside it (SeedVR2's VAE): the helper catalog installs those with their row, so this queue answers it as a
 * typed conflict naming the file; any other target lost its source, which is a fault of ours.
 * @throws {AppError} `CONFLICT` (`helper-file`) for a post-processing target, else `INTERNAL`.
 */
export const lostSource = (target: ModelTarget, spec: ModelFileSpec): never => {
  if (target.kind === 'postprocess') {
    throw conflictRefusal(
      'helper-file',
      `"${spec.name}" installs from the helper catalog: press its row's download there (onart helpers download)`,
      { target: target.id, role: spec.role, name: spec.name },
    );
  }
  throw new AppError('INTERNAL', `"${target.id}" lost the source of "${spec.role}"`);
};
