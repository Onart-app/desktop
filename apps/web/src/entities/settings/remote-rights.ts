import { DEFAULT_REMOTE_RIGHTS, REMOTE_RIGHTS } from '@onart/contracts';
import { computed } from 'vue';

import { useSettingActs } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { doorOf, isLoopbackHost } from '../../shared/lib/index.ts';
import { useSettings } from './queries.ts';
import { useSettingSwitch } from './setting-switch.ts';

import type { RemoteRight, RemoteRights } from '@onart/contracts';
import type { DoorState } from '../../shared/lib/index.ts';

const rights = () => w().web.entities.settings.rights;

/**
 * The words of the «Що можна з інших пристроїв» row of «Мережа» and of its page (the one table: the row, the page and every disabled door read it):
 * the row's title, its summary with every right on (`all`) and with none (`none`), and the fact row of the page that no right opens (`pcOnly`).
 * Each is read from the tree when asked, so the table kept follows the language.
 */
export const RIGHTS_WORDS = {
  get title() {
    return rights().title;
  },
  get all() {
    return rights().all;
  },
  get none() {
    return rights().none;
  },
  pcOnly: {
    get title() {
      return rights().pcOnly.title;
    },
    get description() {
      return rights().pcOnly.description;
    },
  },
};

/** Each right's switch: its title and the one line saying what it covers, read from the tree when asked. */
export const RIGHT_WORDS: Readonly<Record<RemoteRight, { title: string; description: string }>> =
  Object.fromEntries(
    REMOTE_RIGHTS.map((right) => [
      right,
      {
        get title() {
          return rights()[right].title;
        },
        get description() {
          return rights()[right].description;
        },
      },
    ]),
  ) as Record<RemoteRight, { title: string; description: string }>;

/** What the row says under its title: the titles of the rights that are on, joined; every right on, or none, has a phrase of its own. */
function rightsSummary(rights: RemoteRights): string {
  const on = REMOTE_RIGHTS.filter((right) => rights[right]);
  if (on.length === REMOTE_RIGHTS.length) {
    return RIGHTS_WORDS.all;
  }
  return on.length === 0
    ? RIGHTS_WORDS.none
    : on.map((right) => RIGHT_WORDS[right].title).join(', ');
}

/**
 * The rights in force (`settings.get`'s `remote.rights`; a studio that predates them reads as the defaults) and the doors they open on
 * this device. Nothing is copied: the settings query follows `settings.changed`, so a switch moved on the PC reaches an open phone window at once.
 */
export function useRemoteRights() {
  const settings = useSettings();
  const onPc = isLoopbackHost(window.location.hostname);
  const rights = computed<RemoteRights>(
    () => settings.data.value?.remote?.rights ?? DEFAULT_REMOTE_RIGHTS,
  );
  return {
    settings,
    onPc,
    rights,
    /** The row's summary. */
    summary: computed(() => rightsSummary(rights.value)),
    /** The door of `right` on this device now. */
    door: (right: RemoteRight): DoorState => doorOf(right, rights.value, onPc),
  };
}

/**
 * One switch per right for the page: `on` follows the stored right, a press is ONE `settings.set` that enters the action history, a refusal puts it
 * back with «Не збережено». Only this PC sends them (the server refuses the same call from any other device).
 */
export function useRightSwitches() {
  const acts = useSettingActs();
  const { rights } = useRemoteRights();
  return Object.fromEntries(
    REMOTE_RIGHTS.map((right) => [
      right,
      useSettingSwitch(
        computed(() => rights.value[right]),
        (next) =>
          acts.act(
            { remote: { rights: { [right]: next } } },
            w().web.entities.settings.rights.toggled(RIGHT_WORDS[right].title, next),
          ),
      ),
    ]),
  ) as Record<RemoteRight, ReturnType<typeof useSettingSwitch>>;
}

/**
 * Whether this device reads a setting as a fact, with no control: it is not this PC and its right «Налаштування» is off. The form follows the device and the
 * right, never the window's width; a section that stays this PC's whatever the rights say (the network, the folders) keeps its own `!isLoopbackHost`.
 */
export function useSettingsReadOnly() {
  const { door } = useRemoteRights();
  return computed(() => !door('settings').open);
}

/**
 * The door of the right «Моделі» on this device, for the catalogs: downloads, stops and deletes of models follow it (live: the settings query), while «Відкрити теку» stays this PC's
 * (the catalog's own `phone`). Pass it down as `door` beside `phone`.
 */
export function useModelsDoor() {
  const { door } = useRemoteRights();
  return computed(() => door('models'));
}
