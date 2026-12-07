import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { useSettingActs } from '../../shared/api/index.ts';
import { usePasswordOn, usePasswordSet } from './password-switch.ts';
import { useSettings } from './queries.ts';
import { useSettingSwitch } from './setting-switch.ts';

import type { HttpsProblem, NetworkNotice } from '@onart/contracts';

/** The one-line description under the access switch wherever it is drawn (short: the top bar's popover is narrow). */
export const lanDescription = (): string => w().web.entities.settings.lan.description;

/**
 * An access switch pressed on somewhere that has no room for the password form (the top bar's popover) leaves its ask here: the «Мережа»
 * section, which draws the form, takes it when it appears and clears it. The access stays off until the password is saved.
 */
export const useLanAskStore = defineStore('lan-ask', () => {
  /** The access was asked on with no password yet: the section opens its password form. */
  const pending = ref(false);
  return { pending };
});

/** What {@link lanNote} reads. */
export interface LanNoteInput {
  /** `network.lan` as configured. */
  configured: boolean;
  /** `networkInForce.lan`: what the process listens on now. */
  inForce: boolean;
  /** `networkInForce.pinned`. */
  pinned: boolean;
  /** `networkInForce.notice`: the studio closed the access by itself on a network it had not been used on. */
  notice?: NetworkNotice | undefined;
  /** `networkInForce.httpsProblem`: why no other device is served though the access is on. */
  httpsProblem?: HttpsProblem | undefined;
}

/** The state words beside the access switch: short facts in the tertiary tone, none when there is nothing to say. */
export interface LanNote {
  kind: 'facts';
  parts: string[];
}

/**
 * The note beside the access switch: while the access is on and the https door could not open, why no other device is served
 * («Порт 9244 зайнятий», «Сертифікат не створено»); «Задано під час запуску» for a `--port` process, which never takes the setting, while the
 * configured switch is not the one in force; then, while the studio's closing of the access on an unknown network stands,
 * «Нова мережа «Home»»; otherwise nothing: the switch says on or off itself. «Мережа» and the top bar's QR popover say the same words.
 */
export function lanNote(input: LanNoteInput): LanNote {
  if (input.httpsProblem !== undefined) {
    const problem = input.httpsProblem;
    return {
      kind: 'facts',
      parts: [
        problem.reason === 'busy'
          ? w().web.shared.lib.lanWords.httpsBusy(problem.port)
          : w().web.shared.lib.lanWords.httpsFailed,
      ],
    };
  }
  if (input.pinned && input.configured !== input.inForce) {
    return { kind: 'facts', parts: [w().web.shared.lib.lanWords.pinned] };
  }
  if (input.notice !== undefined && !input.inForce) {
    const { network } = input.notice;
    return {
      kind: 'facts',
      parts: [
        network === undefined
          ? w().web.shared.lib.lanWords.unreadNetwork
          : w().web.shared.lib.lanWords.newNetwork(network),
      ],
    };
  }
  return { kind: 'facts', parts: [] };
}

/**
 * The access switch (`LAN_ACCESS`), for every place that draws it (the «Мережа» section, the top bar's QR popover): the
 * switch's value (following the stored setting: the first arrival, a change made anywhere, the answer of its own pick),
 * `setLan` — ONE `settings.set {network:{lan}}` that enters the action history, a refusal puts the switch back with the toast «Не збережено» — and the note
 * with the words of {@link lanNote}. `askLan` is the press every switch goes through: the first enable asks for the password
 * (`askPassword` shows the ask where the caller can) and turns nothing on. `inForce` is what the process listens on now (`settings.get`'s
 * `networkInForce`). Nothing is copied but the switch's pending pick; the view follows `settings.changed`, never the answer.
 */
export function useLanSwitch() {
  const settings = useSettings();
  const acts = useSettingActs();
  const passwordSet = usePasswordSet();
  const passwordOn = usePasswordOn();

  const stored = computed(() => settings.data.value?.network.lan ?? false);
  const inForce = computed(() => settings.data.value?.networkInForce);
  const pinned = computed(() => inForce.value?.pinned ?? false);

  const { on: lan, pickSwitch: setLan } = useSettingSwitch(stored, (next) =>
    acts.act(
      {
        network: { lan: next },
        // Access stands behind its password: a stored password whose switch is off is switched on in the same write.
        ...(next && passwordSet.value && !passwordOn.value ? { access: { passwordOn: true } } : {}),
      },
      w().web.entities.settings.lan.toggled(w().common.lanAccess, next),
    ),
  );

  /**
   * A press of the switch: the first enable, while no password is set, asks for it instead of turning on; turning off, and turning on
   * once a password stands, set the access at once (a stored password that is off goes on with it).
   */
  async function askLan(next: boolean, askPassword: () => void): Promise<void> {
    if (next && !passwordSet.value) {
      askPassword();
      return;
    }
    await setLan(next);
  }

  return {
    settings,
    lan,
    setLan,
    askLan,
    stored,
    inForce,
    note: computed(() =>
      lanNote({
        configured: stored.value,
        inForce: inForce.value?.lan ?? stored.value,
        pinned: pinned.value,
        notice: inForce.value?.notice,
        httpsProblem: inForce.value?.httpsProblem,
      }),
    ),
  };
}
