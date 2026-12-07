import { defineStore } from 'pinia';
import { ref } from 'vue';

import type { EngineAct } from './engine-act.ts';

/**
 * A press that asks the page for what a missing engine needs (the button of the toast of a door that needs the engine): the page's root
 * hears `seq` change and shows the first run's engine step (closing the settings window first, which would hide it), and the window that
 * answers the ask (`serve`) does what `act` says: the download stays on that step, a PC that cannot draw locally goes on to the servers'
 * section. UI state, one counter; the toast lives in `shared/ui`, where every entity that has such a door can reach it, and the window
 * in `entities/environment`.
 */
export const useEngineStepAsk = defineStore('engine-step-ask', () => {
  const seq = ref(0);
  const act = ref<EngineAct>('download');
  /** The ask the window already answered. */
  const served = ref(0);

  /** Asks the page for the engine step; `wanted` says what the press offered. */
  function ask(wanted: EngineAct = 'download'): void {
    act.value = wanted;
    seq.value += 1;
  }

  /** What the last ask offered when nobody has answered it yet (and now somebody has), else null. */
  function serve(): EngineAct | null {
    if (served.value === seq.value) {
      return null;
    }
    served.value = seq.value;
    return act.value;
  }

  return { seq, ask, serve };
});
