import { useQueryClient } from '@tanstack/vue-query';
import { computed } from 'vue';

import { restoreOf, useActiveJobs, useQueuePaused } from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { framesWord } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { clearQueueWithUndo } from './clear-queue.ts';
import { restoreFlips } from './queue-act.ts';
import { skipOnServer } from './skip-job.ts';

import type { Restore } from '../../entities/frame/index.ts';
import type { Tally } from '../../shared/ui/index.ts';
import type { Job, JobId, LlmTaskId, SystemStatus, TurnId } from '@onart/contracts';

/** What a failed pause or resume says. */
const pauseFailedText = (pause: boolean): string =>
  pause ? w().web.features.queueActions.pauseFailed : w().web.features.queueActions.resumeFailed;

/** What a cancel says: nothing left to take off, a whole turn, or one frame. */
function cancelText(cancelled: number, whole: boolean): string {
  const words = w().web.features.queueActions;
  return cancelled === 0 ? words.alreadyDone : whole ? words.turnCancelled : words.frameCancelled;
}

/**
 * What a cancel is about: one job (a pending tile's ×, a «Зараз» row), some jobs of a turn (a «Далі» row) or a whole turn. `lowering`
 * names the turn whose frames a row's stepper lowers: its toast counts the frames, and a run of such toasts is one.
 */
type CancelTarget =
  { job: JobId } | { jobs: readonly JobId[]; lowering?: TurnId } | { turn: TurnId };

/** What a lowering from the stepper adds to the toasts of the lowerings before it: «Кадр знято», then «Знято 3 кадри». */
function loweringTally(turn: TurnId, count: number): Tally {
  return {
    kind: `queue-lower:${turn}`,
    count,
    say: (total) =>
      total === 1
        ? w().web.features.queueActions.frameCancelled
        : w().web.features.queueActions.framesLowered(framesWord(total)),
  };
}

/** Asks the studio to stop the target's jobs; the ids it did stop (empty when they had all finished). */
async function cancelOnServer(
  client: ReturnType<typeof useStudioApi>['client'],
  target: CancelTarget,
  ids: readonly JobId[],
): Promise<JobId[]> {
  if ('turn' in target) {
    return (await client.jobs.cancel({ turnId: target.turn })).cancelled;
  }
  const results = await Promise.all(ids.map((id) => client.jobs.cancel({ id })));
  return results.flatMap((result) => result.cancelled);
}

/** What puts the cancelled jobs back into their own request; the thread is read when the undo runs. */
async function restoresOfCancelled(
  client: ReturnType<typeof useStudioApi>['client'],
  cancelled: readonly Job[],
): Promise<Restore[]> {
  const [first] = cancelled;
  if (first === undefined) {
    return [];
  }
  const { turns } = await client.threads.get({ id: first.threadId });
  const turn = turns.find((item) => item.id === first.turnId);
  const restore =
    turn &&
    restoreOf(
      turn,
      first.turnId,
      cancelled.map((job) => job.seed),
    );
  if (!restore) {
    throw new Error('the request is gone');
  }
  return [restore];
}

/** Adds `count` frames to a queued request (`generate.more`): no toast, the number on its row is the feedback; a refusal is a short failed one. False when refused. */
async function moreOnServer(
  client: ReturnType<typeof useStudioApi>['client'],
  turnId: TurnId,
  count: number,
): Promise<boolean> {
  try {
    await client.generate.more({ turnId, count });
    return true;
  } catch {
    showToast({ text: w().web.features.queueActions.moreFailed, failed: true });
    return false;
  }
}

/**
 * Takes a call to the local LLM off the queue (`llm.cancel`): a waiting one never runs, a running one is
 * aborted. No toast: the row leaving the popover is the answer, and the call's own caller says «Запит до асистента
 * знято» if it is ✦. Nothing to take off (it ended a moment ago) is not an error.
 */
async function cancelLlmTask(
  client: ReturnType<typeof useStudioApi>['client'],
  id: LlmTaskId,
): Promise<void> {
  try {
    await client.llm.cancel({ id });
  } catch {
    showToast({ text: w().web.features.queueActions.llmCancelFailed, failed: true });
  }
}

/**
 * The queue's actions for the top bar's popover and the pending tiles: pause and resume,
 * and cancelling one job or a whole turn. Pause and resume give no toast (the button and the dot are
 * the feedback). Cancelling is «зняти» (so «Скасувати» stays the undo's word): the toast says «Кадр знято» /
 * «Хід знято» with «Скасувати», or «Уже готово»
 * when nothing was stopped (the jobs finished first). A cancelled job cannot come back, so the undo
 * puts the cancelled seeds back into the same request (`generate.more`; a post-processing run goes again by
 * `postprocess.run`). A failure is a short toast. `cancelLlm(id)` takes an LLM call off the
 * queue; `clearQueue()` takes off everything that has not started (`queue.clear`) with an undo. `moreFrames(turn, n)` adds frames to a
 * queued request, and `lowerFrames(turn, ids)` is a cancel from a row's stepper: its toast counts the frames («Знято 3 кадри»), a run of
 * them is one toast, and its undo puts every seed back. Call it in `setup`.
 */
export function useQueueActions() {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const jobs = useActiveJobs();
  const paused = useQueuePaused();

  const liveJobs = computed<readonly Job[]>(() => jobs.data.value ?? []);

  /** Puts a `queue.pause` / `queue.resume` answer into the cached status, ahead of its event. */
  function applyQueue(queue: SystemStatus['queue']): void {
    queryClient.setQueryData<SystemStatus>(
      orpc.system.status.key({ type: 'query' }),
      (status) => status && { ...status, queue },
    );
  }

  const refreshJobs = (): void => void queryClient.invalidateQueries({ queryKey: orpc.jobs.key() });

  /** Pauses the queue (the running job stops and waits first; nothing starts) or resumes it. */
  async function setPaused(pause: boolean): Promise<void> {
    try {
      applyQueue(await (pause ? client.queue.pause() : client.queue.resume()));
    } catch {
      showToast({ text: pauseFailedText(pause), failed: true });
    }
  }

  /** Pauses a running queue, resumes a paused one. */
  function togglePause(): Promise<void> {
    return setPaused(!paused.value);
  }

  /** Cancels a job or a turn; the toast says what was stopped and offers the undo. False when the call failed or stopped nothing. */
  async function cancel(target: CancelTarget): Promise<boolean> {
    const ids = 'jobs' in target ? target.jobs : 'job' in target ? [target.job] : [];
    const lowering = 'jobs' in target ? target.lowering : undefined;
    const whole = 'turn' in target || ids.length > 1;
    // read before the call: the events that follow it drop the stopped jobs from the cache
    const before = liveJobs.value.filter((job) =>
      'turn' in target ? job.turnId === target.turn : ids.includes(job.id),
    );
    try {
      const cancelled = await cancelOnServer(client, target, ids);
      const stopped = before.filter((job) => cancelled.includes(job.id));
      const tally = lowering === undefined ? undefined : loweringTally(lowering, stopped.length);
      const text = tally?.say(stopped.length) ?? cancelText(cancelled.length, whole);
      showToast(
        stopped.length === 0
          ? { text: cancelText(0, whole) }
          : {
              text,
              mark: 'queue' as const,
              ...(tally === undefined ? {} : { tally }),
              ...restoreFlips(client, () => restoresOfCancelled(client, stopped), refreshJobs),
            },
      );
      refreshJobs();
      return cancelled.length > 0;
    } catch {
      showToast({ text: w().web.features.queueActions.cancelFailed, failed: true });
      return false;
    }
  }

  return {
    paused,
    togglePause,
    setPaused,
    cancelJob: (id: JobId) => cancel({ job: id }),
    skipJob: (id: JobId) => skipOnServer(client, id),
    cancelTurn: (id: TurnId) => cancel({ turn: id }),
    cancelJobs: (ids: readonly JobId[]) => cancel({ jobs: ids }),
    moreFrames: (turnId: TurnId, count: number) => moreOnServer(client, turnId, count),
    lowerFrames: (turnId: TurnId, ids: readonly JobId[]) => cancel({ jobs: ids, lowering: turnId }),
    cancelLlm: (id: LlmTaskId) => cancelLlmTask(client, id),
    clearQueue: () => clearQueueWithUndo(client, refreshJobs),
  };
}
