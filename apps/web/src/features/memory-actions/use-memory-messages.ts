import { computed, watch } from 'vue';

import { useActiveJobs } from '../../entities/frame/index.ts';
import { settleOffers, showHolderToast, useMemoryActions } from '../../entities/memory/index.ts';
import { dismissToast } from '../../shared/ui/index.ts';

import type { ModelMemory } from '@onart/contracts';
import type { Ref } from 'vue';

/**
 * The messages the memory sends on its own, while the memory pill is on screen: the offer toasts of a submit
 * close once their parts are on their way into memory (`settleOffers`, so a toast lives exactly as long as the frames wait), and
 * a spell of frames that wait for working room the studio's own helper holds raises one toast «VRAM тримає асистент» with
 * «З памʼяті» (`waitingFor.room` of an active job, holder `llm`, and only for a helper placed `vram`: the studio
 * parks an `auto` one by itself); it closes when the spell ends, and a toast the user
 * closed does not come back within the same spell. Call it in `setup` with the memory reading the pill polls.
 */
export function useMemoryMessages(memory: Ref<ModelMemory | undefined>): void {
  const jobs = useActiveJobs();
  const actions = useMemoryActions();
  let holderToast: number | null = null;

  watch(
    memory,
    (reading) => {
      if (reading !== undefined) {
        settleOffers(reading);
      }
    },
    { immediate: true },
  );

  // the helper is the frames' to unload only when it was placed `vram`: an `auto` helper is parked by the studio itself
  const helperPinned = computed(
    () =>
      memory.value?.parts.some((part) => part.role === 'llm' && part.placement === 'vram') === true,
  );
  const helperHolds = computed(
    () =>
      helperPinned.value &&
      (jobs.data.value ?? []).some(
        (job) =>
          job.waitingFor?.kind === 'room' &&
          job.waitingFor.room.holders.some((holder) => holder.who === 'llm' && holder.mb > 0),
      ),
  );
  watch(
    helperHolds,
    (holds) => {
      if (holds && holderToast === null) {
        holderToast = showHolderToast(() => {
          void actions.unload([{ llm: true }]);
        });
      } else if (!holds && holderToast !== null) {
        dismissToast(holderToast);
        holderToast = null;
      }
    },
    { immediate: true },
  );
}
