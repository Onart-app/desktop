import { AppError, isRecord } from '@onart/contracts';

import { hashPassword } from './access-password.ts';

import type { StudioConfig } from './config.ts';
import type { AccessRefusalDetails, AccessSettingsPatchSchema } from '@onart/contracts';
import type { z } from 'zod';

/** A validated change of the access section (the password's length already judged by the contract). */
export type AccessPatch = z.output<typeof AccessSettingsPatchSchema>;

/**
 * The hash other devices are held to now: the stored one while the switch is on, else none. The gate, the stream guard and the
 * network watch read this, never the stored hash alone, so a password kept while the switch is off asks nobody.
 */
export const guardingHash = (access: StudioConfig['access']): string | undefined =>
  access.passwordOn ? access.passwordHash : undefined;

/**
 * What a change writes into the `access` section, computed before the file is touched. `hash`: `undefined` when the change does
 * not name the password, `null` for `''` (forget it), else the salted hash of the new password; the password itself goes no
 * further than this call. `on` is the switch as it stands after the change, written out every time: a file that holds a hash
 * and no switch reads as on (a config from before the switch), so a hash is never written without its switch.
 */
export interface AccessWrite {
  readonly hash: string | null | undefined;
  readonly on: boolean;
}

/** The write a change makes, or `undefined` when it names neither the password nor the switch. Forgetting the password ends the switch. */
export const accessWrite = async (
  patch: AccessPatch | undefined,
  current: Pick<StudioConfig, 'access'>,
): Promise<AccessWrite | undefined> => {
  if (patch === undefined || (patch.password === undefined && patch.passwordOn === undefined)) {
    return undefined;
  }
  const hash =
    patch.password === undefined
      ? undefined
      : patch.password === ''
        ? null
        : await hashPassword(patch.password);
  return { hash, on: hash !== null && (patch.passwordOn ?? current.access.passwordOn) };
};

/**
 * The refusal of a switch turned on with no password to ask for, or `undefined`. Judged on what the change would leave: a
 * password given in the same call counts, one forgotten in it does not. Nothing else about the section can be refused.
 *
 * @returns the `INVALID_INPUT` with `details { key, reason }` (`AccessRefusalDetails`)
 */
export const accessRefusal = (
  patch: AccessPatch | undefined,
  current: Pick<StudioConfig, 'access'>,
): AppError | undefined => {
  if (patch?.passwordOn !== true) {
    return undefined;
  }
  const stored =
    patch.password === undefined
      ? current.access.passwordHash !== undefined
      : patch.password !== '';
  if (stored) {
    return undefined;
  }
  const details: AccessRefusalDetails = { key: 'access.passwordOn', reason: 'no-password' };
  return new AppError('INVALID_INPUT', 'Set a password before turning it on', { details });
};

/**
 * The `access` key a change adds to `config.json`: the new hash written, or the old one removed for `null`, and the switch as
 * {@link accessWrite} says. Nothing when the change names neither (`write` undefined).
 */
export const accessPart = (stored: unknown, write: AccessWrite | undefined): object => {
  if (write === undefined) {
    return {};
  }
  const kept = Object.entries(isRecord(stored) ? stored : {}).filter(
    ([key]) => key !== 'passwordHash' || write.hash === undefined,
  );
  return {
    access: {
      ...Object.fromEntries(kept),
      ...(typeof write.hash === 'string' ? { passwordHash: write.hash } : {}),
      passwordOn: write.on,
    },
  };
};
