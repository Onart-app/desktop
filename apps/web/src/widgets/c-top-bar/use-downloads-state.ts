import { w } from '../../shared/i18n/index.ts';
import { computed, onScopeDispose, ref, watch } from 'vue';

import {
  isStalled,
  runningPercent,
  totalsOf,
  useActiveDownloads,
  useDownloadsRun,
  useEndedDownloads,
} from '../../entities/downloads/index.ts';
import { formatPercent } from '../../shared/lib/index.ts';
import { downloadsDot } from './bar-dot.ts';
import { downloadsTip } from './downloads-labels.ts';
import { useSettledDot } from './use-bar-dot.ts';

/**
 * What the studio's download chain says right now, for everything in the bar that shows it: the downloads icon (`c-downloads-status`) and the
 * phone's sheet row (`c-more-sheet`). `files` is the chain's list, `active` whether any file downloads, `percent` the running model's
 * (the whole run stands in `tip`), `dot` the icon's dot (lit while the bytes move, blinking once they stand still, red for a failure
 * left to retry when nothing downloads), `failed` whether a failed file waits for a retry even while others download (the phone's «⋯» says it then), `run` the live byte counts. The 1 s clock that lets a stopped download say «стоїть» runs only while files download. Call it
 * in `setup`.
 */
export function useDownloadsState() {
  const downloads = useActiveDownloads();
  const run = useDownloadsRun();
  const ended = useEndedDownloads();

  const files = computed(() => downloads.data.value?.downloads ?? []);
  const totals = computed(() => totalsOf(files.value, run.doneBytes));
  const active = computed(() => files.value.length > 0);
  // the clock that lets a download which stopped sending events say it stands still; it runs only while files download
  const now = ref(Date.now());
  // when this page first saw files download: a page opened in the middle of a run has no event to say when the bytes last moved
  const seenAt = ref(Date.now());
  let clock: ReturnType<typeof setInterval> | undefined;
  watch(
    active,
    (on) => {
      clearInterval(clock);
      clock = on
        ? setInterval(() => {
            now.value = Date.now();
          }, 1000)
        : undefined;
      now.value = Date.now();
      seenAt.value = now.value;
    },
    { immediate: true },
  );
  onScopeDispose(() => {
    clearInterval(clock);
  });
  const stalled = computed(() => active.value && isStalled(run.movedAt ?? seenAt.value, now.value));
  // the running model's percent, as its row says it; the whole run (every queued model) stands in the tooltip
  const percent = computed(
    () => runningPercent(files.value, run.doneByOwner) ?? totals.value.percent,
  );
  const tip = computed(() => {
    const base = downloadsTip(totals.value, run.rate, stalled.value);
    return active.value && percent.value !== totals.value.percent
      ? `${base} | ${w().web.widgets.cTopBar.downloads.total(formatPercent(totals.value.percent))}`
      : base;
  });
  // a failed file waits for another try (whether or not other files download now)
  const failed = computed(() => (ended.data.value?.failed.length ?? 0) > 0);
  // the queue's dot mechanic: lit while the bytes move, blinking once they have stood still
  const dot = useSettledDot(
    computed(() => downloadsDot(active.value, stalled.value, failed.value)),
  );
  /** Whether the studio has answered: nothing is drawn before it does. */
  const shown = computed(() => downloads.data.value !== undefined);

  return { files, run, active, stalled, percent, tip, dot, failed, shown };
}
