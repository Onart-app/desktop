import { resolvePathArg } from '@onart/contracts';

import { invalidInput } from './failure.ts';

import type { CliEnvironment } from './environment.ts';
import type { CliFailure } from './failure.ts';

/** A path that names a place on its own: `E:\x`, `\\wsl.localhost\…` or `/mnt/e/x`. */
const ABSOLUTE_PATH = /^(?:[A-Za-z]:[\\/]|\\\\|\/(?!\/))/;

/** True for an absolute Windows or WSL path. */
export const isAbsolutePath = (path: string): boolean => ABSOLUTE_PATH.test(path);

/** A typed folder (any path form) as the Windows path the studio takes, or the refusal that names it under `field`. */
export function windowsFolder(
  io: CliEnvironment,
  typed: string,
  field: string,
): string | CliFailure {
  try {
    return resolvePathArg(typed, { cwd: io.cwd, distro: io.env.WSL_DISTRO_NAME }).win;
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message, { [field]: typed });
    }
    throw error;
  }
}
