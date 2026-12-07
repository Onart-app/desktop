import { w } from '../../../shared/i18n/index.ts';
import { jobFailureWord } from '../../../entities/frame/index.ts';
import { clockText, dayClockText } from '../../../shared/lib/index.ts';
import { NOTIFICATIONS_WORDS } from '../notifications-labels.ts';
import { describeRow } from './queue-labels.ts';

import type { FinishedRecord } from '../../../shared/lib/index.ts';
import type { HistoryRowView } from '../history-labels.ts';
import type { RowContext } from './queue-labels.ts';

/** The words of the list of finished jobs: its head, its «Очистити», a failed job's mark and the row's ×. */
export const FINISHED_WORDS = {
  get head() {
    return w().web.widgets.cTopBar.queue.finished;
  },
  clear: NOTIFICATIONS_WORDS.clear,
  failed: NOTIFICATIONS_WORDS.failed,
  remove: NOTIFICATIONS_WORDS.remove,
} as const;

/**
 * The finished jobs as rows drawn like the action history's: the job's words (its prompt line, its procedure or its model, as its queue row
 * read them) and its clock on the left, and in the right box a × that takes the record off the list and nothing else. A failed job's words are
 * dimmed, the alert hangs where its thumbnail would, its time line leads with the short reason and its hover says so. `records` is the store's, oldest first; the view is newest first.
 */
export function finishedView(
  records: readonly FinishedRecord[],
  context: RowContext,
): HistoryRowView[] {
  return records
    .map((record): HistoryRowView => {
      const { job } = record;
      const words = describeRow(
        {
          kind: 'job',
          key: job.id,
          scope: 'next',
          job,
          turnId: job.turnId,
          count: 1,
          jobIds: [],
          prompt: job.prompt ?? null,
        },
        context,
      );
      const failed = job.state === 'failed';
      return {
        key: job.id,
        text: words.text,
        // a failed job says why on its time's line, in the words of its error code
        time: failed
          ? `${jobFailureWord(job.error)}, ${clockText(record.at)}`
          : clockText(record.at),
        undone: failed,
        dead: false,
        boundary: false,
        button: { target: null, icon: 'close', label: FINISHED_WORDS.remove, kbd: undefined },
        tip: [
          [words.title],
          ...(failed ? [[FINISHED_WORDS.failed]] : []),
          [dayClockText(record.at)],
        ],
        tipText: '',
        reason: '',
        thumb: job.frameId ?? null,
        ...(failed ? { lead: { icon: 'alert' as const, danger: true } } : {}),
      };
    })
    .reverse();
}
