import { defineStore } from 'pinia';
import { ref } from 'vue';

import { pushSample, rateOf } from '../../shared/lib/index.ts';
import { downloadKey, ownerKey } from './downloads-model.ts';

import type { RateSample } from '../../shared/lib/index.ts';
import type { DownloadFeed } from './downloads-model.ts';
import type { DownloadFileRef } from '@onart/contracts';

/**
 * What the session knows about the download run that the list cannot say (UI state): the bytes of the files that finished
 * since the queue was last empty, overall and by owner (so neither the overall percent nor a model's own steps back when a file leaves the list) and the speed over the
 * last 10 s across all four catalogs, which share one chain, and when the bytes last moved (a download that stands still
 * says so), and how many files failed per catalog (the end toasts watch it; the failed files themselves are the studio's, `useEndedDownloads`). The speed has this one owner: the Settings «Моделі» panel reads it too. `app/event-cache.ts` feeds it every download event; a reload
 * forgets it (the list alone then counts the files in flight).
 */
export const useDownloadsRun = defineStore('downloads-run', () => {
  /** Bytes of the files of the current run that are whole. */
  const doneBytes = ref(0);
  /** The same bytes by owner (`ownerKey`): a model's row keeps the files of it that finished, so its percent never steps back. */
  const doneByOwner = ref<Record<string, number>>({});
  /** Bytes a second over the last 10 s; null while unknown. */
  const rate = ref<number | null>(null);
  /** When the bytes of the run last grew (ms), or the run began; null with nothing queued. `isStalled` reads it. */
  const movedAt = ref<number | null>(null);

  /** How many files have failed since the page opened, per catalog: each count is a signal the end toasts watch. */
  const failures = ref<Record<DownloadFeed['catalog'], number>>({
    models: 0,
    loras: 0,
    llm: 0,
    helpers: 0,
  });

  /** Bytes on disk of each file still in the queue, by `downloadKey`. */
  const live = new Map<string, number>();
  let samples: RateSample[] = [];
  /** Bytes of the run at the last reading. */
  let bytes = 0;

  function bytesNow(): number {
    let sum = doneBytes.value;
    for (const received of live.values()) {
      sum += received;
    }
    return sum;
  }

  function sample(now: number): void {
    const before = bytes;
    bytes = bytesNow();
    if (bytes > before) {
      movedAt.value = now;
    }
    samples = pushSample(samples, { at: now, bytes });
    rate.value = rateOf(samples);
  }

  /** Takes one download event in. */
  function note(feed: DownloadFeed, now: number = Date.now()): void {
    const key = downloadKey(feed);
    const { event } = feed;
    if (event.state === 'queued' && live.size === 0) {
      doneBytes.value = 0;
      doneByOwner.value = {};
      samples = [];
      rate.value = null;
      bytes = 0;
      movedAt.value = now;
    }
    if (event.state === 'queued' || event.state === 'downloading') {
      live.set(key, event.received);
      sample(now);
      return;
    }
    live.delete(key);
    if (event.state === 'failed') {
      failures.value[feed.catalog] += 1;
    }
    if (event.state === 'downloaded') {
      doneBytes.value += event.total;
      const owner = ownerKey(feed);
      doneByOwner.value = {
        ...doneByOwner.value,
        [owner]: (doneByOwner.value[owner] ?? 0) + event.total,
      };
      sample(now);
    } else {
      bytes = bytesNow();
    }
    if (live.size === 0) {
      rate.value = null;
      movedAt.value = null;
    }
  }

  /**
   * Forgets the run: the event stream lost events it cannot replay, so a file whose end was among them would keep the run alive and
   * its dead bytes in the overall percent. Files still downloading re-enter with their next progress event.
   */
  function reset(): void {
    live.clear();
    samples = [];
    bytes = 0;
    doneBytes.value = 0;
    doneByOwner.value = {};
    rate.value = null;
    movedAt.value = null;
  }

  return { doneBytes, doneByOwner, rate, movedAt, failures, note, reset };
});

/**
 * The failures the user dismissed (`useEndedActions`): counts up with each dismissal and carries the files, so every catalog that keeps
 * a failure of the file for its row forgets it too (`app/dismissed-watch.ts` is the one place that fans it out). UI state; a reload forgets it.
 */
export const useDismissedFailures = defineStore('dismissed-failures', () => {
  const seq = ref(0);
  const files = ref<readonly DownloadFileRef[]>([]);

  /** Tells that these failed files are dismissed. */
  function dismissed(done: readonly DownloadFileRef[]): void {
    files.value = done;
    seq.value += 1;
  }

  return { seq, files, dismissed };
});
