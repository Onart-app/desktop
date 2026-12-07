/**
 * The `keys` section of `config.json`: whether keys of one letter or digit act. Pure: the settings store (`settings.ts`)
 * calls it under its one write path. Only departures are written: `singleLetter: true` is the default and removes its key (and the
 * section with it).
 */
import { departuresFile } from './settings-departures.ts';

import type { KeysSettings, KeysSettingsPatch } from '@onart/contracts';

/** What the keys section reads from a config: its raw `keys` section. */
export interface KeysView {
  keys?: KeysSettingsPatch | undefined;
}

/** The `keys` section in force: a switch the file does not name reads as on. */
export const keysSettingsOf = (view: KeysView): KeysSettings => ({
  singleLetter: view.keys?.singleLetter ?? true,
});

/**
 * The `keys` section of `config.json` after a change: the stored keys the patch does not name stay; `singleLetter: true` is left out;
 * `undefined` when nothing is left, so the key goes. The result is validated by the config's own schema afterwards.
 */
export const keysFile = (
  stored: unknown,
  patch: KeysSettingsPatch,
): Record<string, unknown> | undefined => departuresFile(stored, patch, { singleLetter: true });
