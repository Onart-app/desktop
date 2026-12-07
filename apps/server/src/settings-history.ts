/**
 * The `history` section of `config.json`: the depth of the window's action history. Pure: the settings store
 * (`settings.ts`) calls it under its one write path. Only departures are written: a depth equal to `HISTORY_DEPTH.default` removes
 * its key (and the section with it).
 */
import { HISTORY_DEPTH } from '@onart/contracts';

import { departuresFile } from './settings-departures.ts';

import type { HistorySettings, HistorySettingsPatch } from '@onart/contracts';

/** What the history section reads from a config: its raw `history` section. */
export interface HistoryView {
  history?: HistorySettingsPatch | undefined;
}

/** The `history` section in force: a depth the file does not name reads as the default. */
export const historySettingsOf = (view: HistoryView): HistorySettings => ({
  depth: view.history?.depth ?? HISTORY_DEPTH.default,
});

/**
 * The `history` section of `config.json` after a change: the stored keys the patch does not name stay; a depth equal to the default
 * is left out; `undefined` when nothing is left, so the key goes. The result is validated by the config's own schema afterwards.
 */
export const historyFile = (
  stored: unknown,
  patch: HistorySettingsPatch,
): Record<string, unknown> | undefined =>
  departuresFile(stored, patch, { depth: HISTORY_DEPTH.default });
