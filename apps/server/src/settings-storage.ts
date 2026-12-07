/**
 * The `storage` section of `config.json`: after how many days the studio empties the trashes by itself (`trashAfterDays`: 7, 30 or 90;
 * absent is «Ніколи», the default). Pure: the settings store (`settings.ts`) calls it under its one write path. Only departures are
 * written: `null` removes the key (and the section with it).
 */
import { departuresFile } from './settings-departures.ts';

import type { StorageSettings, StorageSettingsPatch } from '@onart/contracts';

/** What the storage section reads from a config: its raw `storage` section. */
export interface StorageView {
  storage?: StorageSettingsPatch | undefined;
}

/** The `storage` section in force: no period is «Ніколи». */
export const storageSettingsOf = (view: StorageView): StorageSettings => ({
  trashAfterDays: view.storage?.trashAfterDays ?? null,
});

/**
 * The `storage` section of `config.json` after a change: `null` (the default) is left out, `undefined` when nothing is left, so the
 * key goes. The result is validated by the config's own schema afterwards.
 */
export const storageFile = (
  stored: unknown,
  patch: StorageSettingsPatch,
): Record<string, unknown> | undefined => departuresFile(stored, patch, { trashAfterDays: null });
