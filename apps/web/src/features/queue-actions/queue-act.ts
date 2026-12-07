import { sendRestore } from '../../entities/frame/index.ts';
import { offerWaiting } from '../../entities/memory/index.ts';

import type { Restore } from '../../entities/frame/index.ts';
import type { StudioClient } from '../../shared/api/index.ts';
import type { ActFlip } from '../../shared/lib/index.ts';
import type { JobId } from '@onart/contracts';

/**
 * The two sides of a queue act that took work off the queue (a cancel, «Очистити чергу»). Undo puts the work back,
 * one request after another (`build` says what: it is asked when the undo runs): the seeds of a generation go back into their own
 * request, so its row, group and count are as they were; redo cancels exactly the jobs that undo added, by id, never a request
 * (it would take later frames of the user's too) nor `queue.clear`, and the next undo puts the work back once more. A failure is
 * rethrown for the history to tell; `refresh` reads the jobs again after each side.
 */
export function restoreFlips(
  client: StudioClient,
  build: () => Promise<readonly Restore[]>,
  refresh: () => void,
): { undo: ActFlip; redo: ActFlip } {
  const sent: JobId[][] = [];
  return {
    undo: async () => {
      // a retry after a failure midway sends only what has not gone yet
      for (const restore of (await build()).slice(sent.length)) {
        const result = await sendRestore(client, restore, (answer) => {
          offerWaiting(answer.waitingFor, client);
        });
        sent.push(result.jobIds);
      }
      refresh();
    },
    redo: async () => {
      // a job leaves the list once cancelled, so a retry after a failure midway takes the rest
      for (let ids = sent[0]; ids !== undefined; ids = sent[0]) {
        for (const id of ids) {
          await client.jobs.cancel({ id });
        }
        sent.shift();
      }
      refresh();
    },
  };
}
