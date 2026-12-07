import { defineStore } from 'pinia';
import { ref } from 'vue';

import { modelFileKey } from '../../shared/lib/index.ts';

import type { FileFailure } from './model-files-view.ts';
import type { ModelDownloadEvent } from '@onart/contracts';

/** `record` without `key`. */
const without = <T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));

/** How a run of downloads ended, for the «Моделі завантажено» toast. */
interface DrainSignal {
  /** Counts up with each run that ended without a failure or a stop. */
  seq: number;
}

/**
 * What the session knows about downloads that the file listing cannot say (UI state): the last failure
 * of each file (the listing only says «missing»), which files belong to the run in progress and how much of each is on disk, and a signal
 * when a run ends clean. The speed is not
 * here: the chain is one pipe across the catalogs, so `useDownloadsRun` (entities/downloads) owns it. `app/event-cache.ts` feeds it every `models.download` event; a reload forgets
 * it (the listing alone then counts the files in flight).
 */
export const useModelDownloadsStore = defineStore('model-downloads', () => {
  /** The last failure of each file, by `modelFileKey`; cleared when the file is queued again. */
  const failures = ref<Record<string, FileFailure>>({});
  /** Bytes on disk of each file of the current run, by `modelFileKey`. */
  const run = ref<Record<string, number>>({});
  /** Counts up when a run ends with every file downloaded. */
  const drained = ref<DrainSignal>({ seq: 0 });

  const active = new Set<string>();
  let spoiled = false;

  function settle(): void {
    if (active.size === 0 && !spoiled && Object.keys(run.value).length > 0) {
      drained.value = { seq: drained.value.seq + 1 };
    }
  }

  /** Takes one `models.download` event in. */
  function note(event: ModelDownloadEvent): void {
    const key = modelFileKey(event.target, event.role, event.variant);
    switch (event.state) {
      case 'queued':
        if (active.size === 0) {
          run.value = {};
          spoiled = false;
        }
        active.add(key);
        failures.value = without(failures.value, key);
        run.value[key] = event.received;
        break;
      case 'downloading':
        active.add(key);
        run.value[key] = event.received;
        break;
      case 'downloaded':
        active.delete(key);
        run.value[key] = event.total;
        settle();
        break;
      case 'failed':
        active.delete(key);
        failures.value[key] = event.error ?? { reason: 'other', message: '' };
        run.value = without(run.value, key);
        spoiled = true;
        break;
      case 'cancelled':
        active.delete(key);
        run.value = without(run.value, key);
        spoiled = true;
        break;
    }
  }

  /**
   * Forgets the files believed to be running: the event stream lost events it cannot replay, so a file whose end was among them would
   * stay in the run for the life of the page and no run would ever end clean. Files still downloading re-enter with their next
   * progress event; the failures stay, they are facts.
   */
  function reset(): void {
    active.clear();
    spoiled = false;
    run.value = {};
  }

  /** Forgets a file's failure (`modelFileKey`): the user dismissed it where the studio lists it. */
  function forget(key: string): void {
    failures.value = without(failures.value, key);
  }

  return { failures, run, drained, note, reset, forget };
});
