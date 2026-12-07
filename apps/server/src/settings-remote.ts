/**
 * The `remote` section of `config.json`: what other devices may do (the five rights, `remote-rights.ts`). Pure: the settings store
 * (`settings.ts`) calls it under its one write path. Only departures are written: a right equal to its default removes its key
 * (and the sections left empty with it), so a studio that never touched the page has no `remote` key.
 */
import { DEFAULT_REMOTE_RIGHTS, isRecord } from '@onart/contracts';

import { departuresFile } from './settings-departures.ts';

import type { RemoteRights, RemoteSettings, RemoteSettingsPatch } from '@onart/contracts';

/** What the remote section reads from a config: its raw `remote` section. */
export interface RemoteView {
  remote?: RemoteSettingsPatch | undefined;
}

/** The rights in force: a right the file does not name reads as its default. */
export const remoteRightsOf = (view: RemoteView): RemoteRights => ({
  ...DEFAULT_REMOTE_RIGHTS,
  ...Object.fromEntries(
    Object.entries(view.remote?.rights ?? {}).filter(([, on]) => on !== undefined),
  ),
});

/** The `remote` section in force. */
export const remoteSettingsOf = (view: RemoteView): RemoteSettings => ({
  rights: remoteRightsOf(view),
});

/**
 * The `remote` section of `config.json` after a change: the rights the patch does not name stay, a right equal to its default is left
 * out, `undefined` when nothing is left, so the key goes. The result is validated by the config's own schema afterwards.
 */
export const remoteFile = (
  stored: unknown,
  patch: RemoteSettingsPatch,
): Record<string, unknown> | undefined => {
  const rights = departuresFile(
    isRecord(stored) ? stored.rights : undefined,
    patch.rights ?? {},
    DEFAULT_REMOTE_RIGHTS,
  );
  return rights === undefined ? undefined : { rights };
};
