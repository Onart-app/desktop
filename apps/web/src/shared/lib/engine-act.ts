import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

import type { LocalTier } from '@onart/contracts';

/** What a place that finds the engine missing offers: its download, or the servers' section for a PC that cannot draw locally. */
export type EngineAct = 'download' | 'connect-server';

/**
 * The act that fits a PC of this tier: a PC with no video card, or one whose switch «Локальна генерація» is off (`local` false), draws through other servers and is never offered the engine's download, every other PC the download. A tier not read yet keeps today's act. The one reader of the tier: the hardware banner,
 * the empty gallery's step, the engine-missing toast and the generate gate all ask it.
 */
export function engineActFor(tier: LocalTier | undefined, local = true): EngineAct {
  return tier === 'none' || !local ? 'connect-server' : 'download';
}

/**
 * What this PC's hardware tier is and whether local generation is switched on, kept where a plain function can read them (UI state): the toast and the generate gate are no component and
 * cannot ask the studio. `entities/environment` writes them whenever the studio's status, the settings or the hardware read arrive.
 */
export const useEngineAct = defineStore('engine-act', () => {
  const tier = ref<LocalTier | undefined>(undefined);
  /** The switch «Локальна генерація» (on until the settings say off). */
  const local = ref(true);
  /** The act that fits this PC now. */
  const act = computed<EngineAct>(() => engineActFor(tier.value, local.value));

  /** Keeps the tier the studio read (`undefined` leaves what was kept). */
  function keep(read: LocalTier | undefined): void {
    if (read !== undefined) {
      tier.value = read;
    }
  }

  /** Keeps the switch the settings carry (`undefined`, not read yet, leaves what was kept). */
  function keepLocal(on: boolean | undefined): void {
    if (on !== undefined) {
      local.value = on;
    }
  }

  return { act, local, keep, keepLocal };
});
