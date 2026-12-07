import { restoreOf } from '../../entities/frame/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { restoreFlips } from './queue-act.ts';

import type { Restore } from '../../entities/frame/index.ts';
import type { StudioClient } from '../../shared/api/index.ts';
import type { QueueClearResult } from '@onart/contracts';

/**
 * The turns a «Очистити чергу» took off as the work that puts them back, in the old queue order: a generation's seeds into their
 * own request (`generate.more`), a post-processing run as it was (`postprocess.run`, as the undo of a single cancel does).
 */
function restoresOf(cleared: QueueClearResult['turns']): Restore[] {
  return cleared.flatMap((entry): Restore[] => {
    const again = restoreOf(entry, entry.turnId, entry.kind === 'generate' ? entry.seeds : []);
    return again === null ? [] : [again];
  });
}

/**
 * «Очистити чергу»: `queue.clear` takes off every job that has not started in one call (the running one
 * goes on); the toast «Чергу очищено» (an empty answer, everything had started: «Уже готово», no undo, like a single cancel) offers «Скасувати», which puts the work back in the old order (a generation's seeds into their own request, post-processing runs as they were) and enters the history; its redo cancels the jobs it added. `refresh` runs after the call and after each flip (the jobs are read again). A failure is a short toast.
 */
export async function clearQueueWithUndo(client: StudioClient, refresh: () => void): Promise<void> {
  try {
    const { turns } = await client.queue.clear();
    showToast(
      turns.length === 0
        ? { text: w().web.features.queueActions.alreadyDone }
        : {
            text: w().web.features.queueActions.queueCleared,
            mark: 'queue' as const,
            ...restoreFlips(client, () => Promise.resolve(restoresOf(turns)), refresh),
          },
    );
    refresh();
  } catch {
    showToast({ text: w().web.features.queueActions.clearFailed, failed: true });
  }
}
