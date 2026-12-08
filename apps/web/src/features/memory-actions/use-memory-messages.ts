import { computed, watch } from 'vue';

import { useActiveJobs } from '../../entities/frame/index.ts';
import {
  settleOffers,
  showHolderToast,
  showNoFitToast,
  useMemoryActions,
} from '../../entities/memory/index.ts';
import { dismissToast } from '../../shared/ui/index.ts';

import type { Job, ModelMemory } from '@onart/contracts';
import type { Ref } from 'vue';

/** The room an active job waits for (`waitingFor.room` of a `waiting_gpu` job), else undefined. */
const roomOf = (job: Job) => (job.waitingFor?.kind === 'room' ? job.waitingFor.room : undefined);

/**
 * One toast for a spell: `show` raises it when `spell` turns true and it is not on screen, and it closes when the spell ends;
 * a toast the user closed does not come back within the same spell.
 */
function spellToast(spell: Ref<boolean>, show: () => number): void {
  let toast: number | null = null;
  watch(
    spell,
    (on) => {
      if (on && toast === null) {
        toast = show();
      } else if (!on && toast !== null) {
        dismissToast(toast);
        toast = null;
      }
    },
    { immediate: true },
  );
}

/**
 * The messages the memory sends on its own, while the memory pill is on screen: the offer toasts of a submit
 * close once their parts are on their way into memory (`settleOffers`, so a toast lives exactly as long as the frames wait), and
 * a spell of frames that wait for working room the studio's own helper holds raises one toast «VRAM тримає асистент» with
 * «З памʼяті» (`waitingFor.room` of an active job, holder `llm`, and only for a helper placed `vram`: the studio
 * parks an `auto` one by itself). A spell of frames whose room no wait will free (`room.note` `no-fit`: other programs or the
 * model itself hold the VRAM) raises one toast with the way out and «Памʼять». Each closes when its spell ends, and a toast the user
 * closed does not come back within the same spell. Call it in `setup` with the memory reading the pill polls.
 */
export function useMemoryMessages(memory: Ref<ModelMemory | undefined>): void {
  const jobs = useActiveJobs();
  const actions = useMemoryActions();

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
          roomOf(job)?.holders.some((holder) => holder.who === 'llm' && holder.mb > 0) === true,
      ),
  );
  spellToast(helperHolds, () =>
    showHolderToast(() => {
      void actions.unload([{ llm: true }]);
    }),
  );
  const noFit = computed(() =>
    (jobs.data.value ?? []).some((job) => roomOf(job)?.note === 'no-fit'),
  );
  spellToast(noFit, showNoFitToast);
}
