import { keepsOffSystemDrive } from '@onart/contracts';

import type { RuntimeLayout } from './runtime-layout.ts';

/**
 * The drive nothing of the studio is put on (`StudioConfig.guardedDrive`): the system drive, e.g. `C:`, in the repo's own
 * layout; undefined for an installed app, which keeps no such guard. Every folder check, the model roots, the engine
 * install and the engine launcher read it from the config, so there is one answer.
 */
export const guardedDriveOf = (layout: Pick<RuntimeLayout, 'mode'>): string | undefined =>
  keepsOffSystemDrive({ packaged: layout.mode === 'packaged' })
    ? (process.env.SystemDrive ?? 'C:')
    : undefined;
