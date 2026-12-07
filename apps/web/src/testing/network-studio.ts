import { fakeSettingsStudio, shareSettings } from './settings-studio.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { SettingsStudio } from './settings-studio.ts';
import { DEFAULT_REMOTE_RIGHTS } from '@onart/contracts';

import type {
  AccessSettings,
  AccessSettingsPatch,
  NetworkSettingsPatch,
  RemoteSettings,
  RemoteSettingsPatch,
  Settings,
} from '@onart/contracts';

/** A studio that also answers `settings.set` for `network`, `access` and `remote`, for tests of the «Мережа» section. */
export interface NetworkStudio extends SettingsStudio {
  /** The `network` patch of every `settings.set`, in order. */
  sets: NetworkSettingsPatch[];
  /** The `access` patch of every `settings.set` that names it, in order. */
  accessSets: AccessSettingsPatch[];
  /** The `remote` patch of every `settings.set` that names it (what other devices may do), in order. */
  remoteSets: RemoteSettingsPatch[];
  /** The next `settings.set` is refused (once): with the studio's INVALID_INPUT, or with a CONFLICT carrying `data` (a busy port). */
  refuseNextSet: (data?: unknown) => void;
  /** While true, `settings.set` stores the change but sends no `settings.changed`. */
  holdEvents: boolean;
  /** Sends the `settings.changed` event for the settings now stored. */
  emitChanged: () => void;
}

/**
 * The access section after a change, as the studio answers it: the password and its switch are apart (a password set leaves the
 * switch as it was), and forgetting the password ends the switch.
 */
const accessAfter = (
  shown: AccessSettings | undefined,
  patch: AccessSettingsPatch,
): AccessSettings => {
  const was = shown ?? { passwordSet: false, passwordOn: false };
  const passwordSet = patch.password === undefined ? was.passwordSet : patch.password !== '';
  return { passwordSet, passwordOn: passwordSet && (patch.passwordOn ?? was.passwordOn) };
};

/** Whether `patch` turns the switch on with no password stored or given in the same call (the studio refuses it). */
const switchesOnWithNoPassword = (
  shown: AccessSettings | undefined,
  patch: AccessSettingsPatch,
): boolean =>
  patch.passwordOn === true && (patch.password ?? '') === '' && shown?.passwordSet !== true;

/** The studio's typed refusal of {@link switchesOnWithNoPassword}. */
const noPasswordRefusal = (): Error =>
  Object.assign(new Error('no password'), {
    code: 'INVALID_INPUT',
    data: { key: 'access.passwordOn', reason: 'no-password' },
  });

/** What one `settings.set` of this studio may name. */
interface SetPatches {
  network?: NetworkSettingsPatch;
  access?: AccessSettingsPatch;
  remote?: RemoteSettingsPatch;
}

/** Keeps the `network`, `access` and `remote` patches of one `settings.set` where the tests read them. */
const recordPatches = (studio: NetworkStudio, { network, access, remote }: SetPatches): void => {
  if (access !== undefined) {
    studio.accessSets.push(structuredClone(access));
  }
  if (network !== undefined) {
    studio.sets.push(structuredClone(network));
  }
  if (remote !== undefined) {
    studio.remoteSets.push(structuredClone(remote));
  }
};

/** The `remote` section after a change: the rights the patch names take their value. */
const remoteAfter = (shown: Settings['remote'], patch: RemoteSettingsPatch): RemoteSettings => ({
  rights: {
    ...(shown?.rights ?? DEFAULT_REMOTE_RIGHTS),
    ...Object.fromEntries(Object.entries(patch.rights ?? {}).filter(([, on]) => on !== undefined)),
  },
});

/** The stored settings after a change (`changed` is the part of `network` it moves). */
const settingsAfter = (
  shown: Settings,
  { access, remote }: SetPatches,
  changed: Partial<Settings['network']>,
): Settings => ({
  ...shown,
  ...(access === undefined ? {} : { access: accessAfter(shown.access, access) }),
  ...(remote === undefined ? {} : { remote: remoteAfter(shown.remote, remote) }),
  network: { ...shown.network, ...changed },
});

/**
 * `fakeSettingsStudio` plus `settings.set` for `network`: it applies the patch to the stored settings (`lan` is live, so
 * `networkInForce.lan` follows it, and so does the port in force: both act at once unless the process is `pinned`), answers the settings, and sends
 * `settings.changed` unless `holdEvents`.
 */
export function fakeNetworkStudio(): NetworkStudio {
  const base = fakeSettingsStudio();
  const feed = base.gallery.studio;
  let refuse: { data: unknown } | null = null;
  let eventId = 1200;
  const studio: NetworkStudio = {
    ...base,
    sets: [],
    accessSets: [],
    remoteSets: [],
    refuseNextSet: (data) => {
      refuse = { data };
    },
    holdEvents: false,
    emitChanged: () => {
      eventId += 1;
      feed.emit({
        id: eventId,
        type: 'settings.changed',
        at: '2026-10-18T10:00:00.000Z',
        data: structuredClone(studio.settings),
      });
    },
  };
  shareSettings(studio, base);
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  const set = (patches: SetPatches) => {
    const { network, access } = patches;
    recordPatches(studio, patches);
    if (refuse !== null) {
      const { data } = refuse;
      refuse = null;
      return Promise.reject(
        Object.assign(new Error('refused'), {
          code: data === undefined ? 'INVALID_INPUT' : 'CONFLICT',
          data,
        }),
      );
    }
    if (access !== undefined && switchesOnWithNoPassword(studio.settings.access, access)) {
      return Promise.reject(noPasswordRefusal());
    }
    const { lan, port } = network ?? {};
    const changed = {
      ...(lan === undefined ? {} : { lan }),
      ...(port === undefined ? {} : { port }),
    };
    studio.settings = settingsAfter(studio.settings, patches, changed);
    if (!studio.networkInForce.pinned) {
      studio.networkInForce = { ...studio.networkInForce, ...changed };
    }
    if (!studio.holdEvents) {
      studio.emitChanged();
    }
    return Promise.resolve(structuredClone(studio.settings));
  };
  feed.client = { ...client, settings: { ...client.settings, set } } as unknown as StudioClient;
  return studio;
}
