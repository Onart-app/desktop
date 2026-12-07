/**
 * The `helpers` section of `config.json`: which file each helper-model kind runs (a name under the kind's folder) and the degrid
 * choice. Pure: the settings store (`settings.ts`) calls it under its one write path. Only departures are written: an empty pick
 * and `degrid: 'auto'` are the defaults, so they remove their key (and the section with it).
 */
import { AppError } from '@onart/contracts';
import { pickRefusal } from '@onart/core';

import { departuresFile } from './settings-departures.ts';

import type { HelpersSettings, HelpersSettingsPatch } from '@onart/contracts';

/**
 * The refusal of a pick that names a file its kind cannot run where it lies (`pickRefusal`: an InSPyReNet checkpoint in a
 * subfolder): `INVALID_INPUT` with `details { key, reason }`, the reason the catalog's row carries. `undefined` when the change
 * names no such file.
 */
export const helpersRefusal = (patch: HelpersSettingsPatch | undefined): AppError | undefined => {
  for (const kind of ['upscaler', 'cutout', 'restorer'] as const) {
    const file = patch?.[kind];
    const reason = file === undefined || file === '' ? undefined : pickRefusal(kind, file);
    if (reason !== undefined) {
      return new AppError('INVALID_INPUT', `${file ?? ''} cannot be picked: ${reason}`, {
        details: { key: `helpers.${kind}`, reason },
      });
    }
  }
  return undefined;
};

/** What the helpers section reads from a config: its raw `helpers` section. */
export interface HelpersView {
  helpers?: HelpersSettingsPatch | undefined;
}

/** The `helpers` section in force: a pick the file does not name is absent (the kind's default), a degrid it does not name is `auto`. */
export const helpersSettingsOf = (view: HelpersView): HelpersSettings => {
  const { upscaler, cutout, restorer, degrid } = view.helpers ?? {};
  return {
    ...(upscaler === undefined || upscaler === '' ? {} : { upscaler }),
    ...(cutout === undefined || cutout === '' ? {} : { cutout }),
    ...(restorer === undefined || restorer === '' ? {} : { restorer }),
    degrid: degrid ?? 'auto',
  };
};

/**
 * The `helpers` section of `config.json` after a change: the stored keys the patch does not name stay; an empty pick and
 * `degrid: 'auto'` are left out; `undefined` when nothing is left, so the key goes. The config's own schema validates the result.
 */
export const helpersFile = (
  stored: unknown,
  patch: HelpersSettingsPatch,
): Record<string, unknown> | undefined =>
  departuresFile(stored, patch, { upscaler: '', cutout: '', restorer: '', degrid: 'auto' });
