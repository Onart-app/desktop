import { holdsOwnWeights } from '@onart/contracts';

import type { ModelTargetFiles } from '@onart/contracts';

/**
 * Whether the model's own weights (a diffusion or checkpoint file, not a shared encoder or VAE) are here in a root the studio
 * writes: the one thing a model's «Видалити» can take away that no other model holds. The kind of a role is the
 * contract's (`holdsOwnWeights`, over the model's `roles` that `models.files` sends); the studio decides again at the call.
 */
export function hasOwnWeights(
  targets: readonly Pick<ModelTargetFiles, 'files' | 'roles'>[],
): boolean {
  return targets.some((target) =>
    target.files.some(
      (file) =>
        file.status.state === 'present' &&
        !file.status.readOnly &&
        file.variant?.origin !== 'local' &&
        holdsOwnWeights(target.roles, file.role),
    ),
  );
}
