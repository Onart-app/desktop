import { progressFraction } from '@onart/contracts';

import {
  countLabel,
  inQueueOrder,
  isDrawingJob,
  jobCount,
  liveVersions,
  requestTotal,
  VERSION_WORDS,
  versionKindWord,
} from '../../entities/frame/index.ts';
import { jobPreviewUrl, shortcutKeys } from '../../shared/lib/index.ts';
import { timeLabel } from './frame-info.ts';

import type { JobCount, PendingEntry } from '../../entities/frame/index.ts';
import type { Frame, FrameId, Job, JobId, ModelInfo, QueueTurnProgress } from '@onart/contracts';

/** One circle of the history bar: a live version of the open card. */
export interface HistoryThumb {
  id: FrameId;
  /** The card's main version: the near-white ring. */
  main: boolean;
  /** The viewer shows this version and it is not the main one: the quieter ring, above its neighbours. */
  open: boolean;
  /** The tooltip: what made it, when, and «Основна» / «Зробити основною». */
  hint: string;
  /** The remove badge (and the touch menu's row) is drawn: another live version remains to stand for the card. */
  removable: boolean;
}

/** The end of the row while a version of the card is being made. */
export interface HistoryWork {
  /** The step the engine is on («12 / 25»); null while it does not count steps. */
  count: JobCount | null;
  /** The share of the steps done, 0 to 1; null while the engine does not count them. */
  progress: number | null;
  /** The job in front: the cell’s badge cancels it. */
  jobId: JobId;
  /** The live preview of the step in progress, only while the job runs. */
  previewUrl: string | null;
  /** The viewer's stage shows this version in the making: it wears the open ring. */
  open: boolean;
  /** The tooltip and the accessible name: «N / M» (the steps, else the card's jobs when several wait), then «Створюється». */
  hint: string;
}

/**
 * A seed of the card's own request that has not landed: the one that draws, or one that waits its turn. The cells follow the versions in
 * the queue's order, so the row reads as the whole request.
 */
export interface HistoryCell {
  /** The job: the drawing cell's badge cancels it. */
  jobId: JobId;
  /** `drawing`: the live preview filling from the bottom with its percent; `waiting`: a square with the queue icon and its place. */
  kind: 'drawing' | 'waiting';
  /** The seed's place in the request, «3/4»: the versions made, then the cells in order. */
  place: string;
  /** The share of the steps done, 0 to 1; null while the engine does not count them (a waiting seed has none). */
  progress: number | null;
  /** The live preview of the step in progress, only while the job runs. */
  previewUrl: string | null;
  /** The viewer's stage shows this seed (only the drawing one can be shown): it wears the open ring. */
  open: boolean;
  /** The tooltip and the accessible name: «У черзі» on a waiting seed, «N / M» and «Створюється» on the drawing one. */
  hint: string;
}

/** What the history bar draws. */
export interface HistoryView {
  thumbs: readonly HistoryThumb[];
  work: HistoryWork | null;
  /** The card's own request's seeds that have not landed (`HistoryContext.batch`), in the queue's order. */
  cells: readonly HistoryCell[];
}

/** What the history depends on besides the card's rows. */
export interface HistoryContext {
  /** The frame the viewer shows (the stage's version is `watching` while one is in the making); null on a card whose first frame has not landed. */
  openId: FrameId | null;
  /** The job of the version in the making the stage shows (a seed of the card's request, or the edit's job in front), if any. */
  watching?: JobId | null;
  /** The work in progress on this card (an edit's jobs as one stack), if any. */
  work: PendingEntry | undefined;
  /** The jobs of the card's own request (`Job.batch`) that wait or run: they end the row as cells, not as the one work cell. */
  batch?: readonly Job[];
  /** The queue's count of that request (`system.status`): the cells' places count the frames as the gallery's tile does. */
  turn?: Pick<QueueTurnProgress, 'total' | 'done' | 'failed' | 'cancelled'> | undefined;
  /** Versions the session has deleted already while the delete can still be undone: they are gone from the bar at once. */
  discarded?: ReadonlySet<FrameId>;
  /** What `models.list` answers, while it has: what made a version is read from its model's modes. */
  models?: readonly ModelInfo[] | undefined;
}

/**
 * The tooltip of a version: what made it, the time, the Ctrl+click that compares it with the version on screen (not on that one itself),
 * and where it stands (main, can be made main).
 */
function hintOf(
  frame: Frame,
  { main, shown }: { main: boolean; shown: boolean },
  models: readonly ModelInfo[] | undefined,
): string {
  return [
    versionKindWord(frame, models),
    timeLabel(frame.createdAt),
    ...(shown ? [] : [`${VERSION_WORDS.compare}: ${shortcutKeys('preview.version-compare')}`]),
    main ? VERSION_WORDS.main : VERSION_WORDS.makeMain,
  ].join('\n');
}

/**
 * The work cell's tooltip: «N / M», then the state. The count is the steps while the engine counts them; before that (queued, loading) the
 * cell stands for the card's jobs, the one in front first («1 / 2»); a lone job that has not counted says the state alone.
 */
function workHint(work: PendingEntry): string {
  const count = work.count ?? (work.more > 0 ? { step: 1, steps: work.more + 1 } : null);
  const state = `${VERSION_WORDS.working}\n${VERSION_WORDS.compareWorking}`;
  return count === null ? state : `${countLabel(count)}\n${state}`;
}

/**
 * The cells of a card's own request that has not landed: its `jobs` in the queue's order, after the `made` versions. A seed's place is
 * the frames that ended before it and its own turn in the cells («3/4»), counted as the tile counts them (`turn`, the queue's count of the
 * request: a failed seed took a place, a cancelled one did not); with no count the versions made stand for the frames that ended.
 */
export function batchCells(
  made: number,
  jobs: readonly Job[],
  turn?: Pick<QueueTurnProgress, 'total' | 'done' | 'failed' | 'cancelled'>,
  watching: JobId | null = null,
): HistoryCell[] {
  const queue = inQueueOrder(jobs);
  const before = turn === undefined ? made : turn.done + turn.failed;
  const total = requestTotal(turn, before + queue.length);
  return queue.map((job, index): HistoryCell => {
    const drawing = isDrawingJob(job);
    const count = jobCount(job);
    return {
      jobId: job.id,
      kind: drawing ? 'drawing' : 'waiting',
      place: `${String(before + index + 1)}/${String(total)}`,
      progress: drawing ? progressFraction(job) : null,
      previewUrl:
        drawing && job.progress?.preview !== undefined
          ? jobPreviewUrl(job.id, job.progress.preview)
          : null,
      open: drawing && job.id === watching,
      hint: drawing
        ? [...(count === null ? [] : [countLabel(count)]), VERSION_WORDS.working].join('\n')
        : VERSION_WORDS.queued,
    };
  });
}

/**
 * The history bar of the open card: its live versions oldest first, left to right as time; the main one ringed; at the end the work in
 * progress. A version in the trash, erased or just deleted leaves no stub (it comes back at its time’s place through «Скасувати», its row or
 * the trash). Null when the card has fewer than two live versions and nothing is being made (the bar is not drawn). A live version can be
 * deleted from here while another live one is left. The seeds of the card's own request that have not landed end the row as cells
 * (`batchCells`), the drawing one first; a card whose first frame has not landed has the cells alone.
 */
export function historyView(rows: readonly Frame[], context: HistoryContext): HistoryView | null {
  const discarded = context.discarded ?? new Set<FrameId>();
  const alive = liveVersions(rows).filter((row) => !discarded.has(row.id));
  const watching = context.watching ?? null;
  const cells = batchCells(alive.length, context.batch ?? [], context.turn, watching);
  if (alive.length < 2 && context.work === undefined && cells.length === 0) {
    return null;
  }
  const thumbs = alive.map((row): HistoryThumb => {
    const main = row.main !== false;
    return {
      id: row.id,
      main,
      open: !main && row.id === context.openId && watching === null,
      hint: hintOf(row, { main, shown: row.id === context.openId }, context.models),
      removable: alive.length > 1,
    };
  });
  const work: HistoryWork | null =
    context.work === undefined
      ? null
      : {
          jobId: context.work.id,
          count: context.work.count,
          progress: context.work.progress,
          previewUrl: context.work.previewUrl,
          open: context.work.id === watching,
          hint: workHint(context.work),
        };
  return { thumbs, work, cells };
}

/** The live version `direction` away from the card's main (`-1` earlier, `1` later) in the row's order, or undefined at the end of the row. */
export function neighbourVersion(rows: readonly Frame[], direction: -1 | 1): FrameId | undefined {
  const live = liveVersions(rows);
  const at = live.findIndex((row) => row.main !== false);
  return at < 0 ? undefined : live[at + direction]?.id;
}
