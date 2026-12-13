import { framesOf, progressFraction } from '@onart/contracts';

import { jobCount, waitsNoFit } from './job-labels.ts';
import { jobPreviewUrl } from '../../shared/lib/index.ts';
import { skipOffered } from './skip-window.ts';

import type {
  CardId,
  Job,
  JobId,
  JobSettled,
  JobState,
  MemoryPartKey,
  ModelId,
  QueueTurnProgress,
  TurnId,
  TurnSummary,
} from '@onart/contracts';
import type { JobCount } from './job-labels.ts';

/** Where the frame in front stands among the frames its request still makes: «2 / 4». */
export interface RequestPlace {
  /** The place of the frame in front, 1-based: the frames that ended before it, plus one. */
  nth: number;
  /** The frames the request still makes: all of them but the cancelled ones. */
  total: number;
}

/**
 * The place of a request's frame in front, counted as the queue's row counts the request (`framesOf`: its frames but the cancelled
 * ones). `turn` is the request's progress in the queue's spell; without it
 * (older studio, no spell) the request is its `live` jobs and the frame in front is the first.
 */
export function requestPlace(
  turn: Pick<QueueTurnProgress, 'total' | 'done' | 'failed' | 'cancelled'> | undefined,
  live: number,
): RequestPlace {
  if (turn === undefined) {
    return { nth: 1, total: live };
  }
  const total = requestTotal(turn, live);
  return { nth: Math.min(turn.done + turn.failed + 1, total), total };
}

/**
 * How many frames a request makes, the «M» of «N з M» wherever a request's frames are counted: the queue's count of its frames
 * (`framesOf`), or the jobs `live` in the queue when they are more (a count that lags a frame behind), at least one. The one owner of
 * the total; a tile and a history cell read it from here.
 */
export function requestTotal(
  turn: Pick<QueueTurnProgress, 'total' | 'cancelled'> | undefined,
  live: number,
): number {
  return Math.max(turn === undefined ? 0 : framesOf(turn), live, 1);
}

/**
 * A request that waits or runs, drawn as one tile: a stack. It shows the frame in front (the job `id`: the one
 * that runs, else the next to run) with its progress and live preview, and says how many frames of the request are still to come.
 */
export interface PendingEntry {
  kind: 'pending';
  /** The request's, so the tile stays the same one while its frames take turns in front. */
  key: string;
  /** The job in front: the one the × cancels. */
  id: JobId;
  /**
   * The card the request founded (the frame in front is a `batch` job): the tile is that card in the making and opens in the
   * viewer by it. Absent on every other stack.
   */
  cardId?: CardId;
  /** The turn the jobs belong to: «Зняти запит» on the tile cancels all of it. */
  turnId: TurnId;
  /** How many more frames of the request wait behind the one in front («ще N у черзі»); 0 for the last one. */
  more: number;
  /** The place of the frame in front among the request's frames and how many the request makes (`requestPlace`): the tile's «2 / 4». */
  nth: number;
  total: number;
  /** The model and the seed of the frame in front, for the hint. */
  model: ModelId;
  seed: number;
  /** The whole prompt of the request when `turns.list` has brought it, else the job's own line of it (the hint's Shift). */
  prompt: string;
  /** What core settled for the frame in front, for the hint; null on a procedure's job (its steps and strength are a stub's) and when unknown. */
  settled: JobSettled | null;
  /** The frame in front is a procedure's job (an upscale, a cutout…): its mode and, where core settled it, the size it will make; the tile's word and the card's step in work read it. */
  procedure?: { mode: string; size?: { width: number; height: number } };
  state: JobState;
  /** How far the engine is, 0..1; null while it does not count steps (queued, loading). */
  progress: number | null;
  /** The job's own progress is a loader node: a model is being loaded for it. */
  loading: boolean;
  /** The step the engine is on and how many there are (the tile reads «12 / 25»); null while it does not count steps. */
  count: JobCount | null;
  /** The frame in front can be ended early now (`skipOffered`): the tile, its menu and the queue row draw the skip act. */
  skip: boolean;
  /** The memory parts a `waiting_model` job waits for (`waitingFor.keys`): the tile says so when one of them failed to load. */
  waitsFor?: readonly MemoryPartKey[];
  /** A `waiting_gpu` job whose room no wait will make (`waitingFor.room.note` `no-fit`): the tile says so. */
  noFit?: true;
  /** The live preview of the step in progress, only while the job runs; null when there is none. */
  previewUrl: string | null;
  /** Width over height of the frames it will make: core's size for the job, a square while it is unknown. */
  aspect: number;
}

/**
 * A job whose model is on its way into memory (`waitingFor.loading`). A job that runs holds its parts, so its own
 * loader node is no load: the tile says what the memory window and the queue say about it («працює», «Генерація»).
 */
function isLoading(job: Job): boolean {
  return job.waitingFor?.kind === 'model' && job.waitingFor.loading;
}

/** What a waiting job's tile says it waits for: the parts of its model, or a room no wait will make. */
function waitOf(job: Job): Pick<PendingEntry, 'waitsFor' | 'noFit'> {
  if (job.waitingFor?.kind === 'model') {
    return { waitsFor: job.waitingFor.keys };
  }
  return waitsNoFit(job) ? { noFit: true } : {};
}

/** The card a job of a request's own card names (`PendingEntry.cardId`); nothing for any other job. */
function ownCardOf(job: Job): { cardId?: CardId } {
  return job.batch === true && job.cardId !== undefined ? { cardId: job.cardId } : {};
}

/** A procedure's job keeps its mode and the size core settled for its output (`PendingEntry.procedure`); nothing for any other job. */
function procedureOf(job: Job): Pick<PendingEntry, 'procedure'> {
  if (job.sourceFrameId === undefined) {
    return {};
  }
  return {
    procedure: {
      mode: job.mode,
      ...(job.settled === undefined
        ? {}
        : { size: { width: job.settled.width, height: job.settled.height } }),
    },
  };
}

/** Where a job stands in the queue: the ones that run come first, then the ones about to, then the waiting. */
const STATE_RANK: Partial<Record<JobState, number>> = {
  running: 0,
  starting: 1,
  waiting_gpu: 2,
  queued: 3,
  // a model that is not held waits behind the jobs that can run now
  waiting_model: 4,
};

/**
 * The jobs that wait or run, in the order the queue runs them: running, then about to run, then waiting; higher priority first; then by
 * arrival, the time and inside one request the job's place in it (`arrivalOf`).
 */
export function inQueueOrder(
  jobs: readonly Job[],
  arrivalOf: (jobId: JobId) => number = () => 0,
): Job[] {
  return jobs
    .filter((job) => STATE_RANK[job.state] !== undefined)
    .sort(
      (a, b) =>
        (STATE_RANK[a.state] ?? 9) - (STATE_RANK[b.state] ?? 9) ||
        b.priority - a.priority ||
        a.createdAt.localeCompare(b.createdAt) ||
        arrivalOf(a.id) - arrivalOf(b.id),
    );
}

/**
 * The pending tiles of `jobs`, one stack per request, laid right to left in the order the queue runs them (4, 3, 2, 1):
 * the stack that runs is the last tile, the request to run next stands left of it, the one to run last comes first. The queue's order: running, then about to run, then waiting;
 * higher priority first; then by arrival — the time, and inside one request (whose jobs share a time)
 * the job's place in it, `arrivalOf`; a request stands where its first job does, and its tile shows that job. A finished
 * job's frame is the newest one and comes right after the pending tiles, so it lands next to its stack and nothing moves;
 * the last frame of a request takes the stack's place.
 */
export function pendingEntries(
  jobs: readonly Job[],
  sectionKey: string,
  turnOf: (turnId: TurnId) => TurnSummary | undefined,
  arrivalOf: (jobId: JobId) => number = () => 0,
): PendingEntry[] {
  const queue = inQueueOrder(jobs, arrivalOf);
  // a request stands where its first job does; the jobs behind it are what is still to come
  const stacks = new Map<TurnId, { front: Job; more: number }>();
  for (const job of queue) {
    const stack = stacks.get(job.turnId);
    if (stack === undefined) {
      stacks.set(job.turnId, { front: job, more: 0 });
    } else {
      stack.more += 1;
    }
  }
  return [...stacks.values()].reverse().map(({ front: job, more }) => {
    const request = turnOf(job.turnId);
    return {
      kind: 'pending',
      key: `${sectionKey}:${job.turnId}`,
      id: job.id,
      ...ownCardOf(job),
      turnId: job.turnId,
      more,
      ...requestPlace(undefined, more + 1),
      model: job.model,
      seed: job.seed,
      prompt: request?.prompt ?? job.prompt ?? '',
      settled: job.sourceFrameId === undefined ? (job.settled ?? null) : null,
      ...procedureOf(job),
      state: job.state,
      progress: progressFraction(job),
      loading: isLoading(job),
      count: jobCount(job),
      skip: skipOffered(job),
      ...waitOf(job),
      previewUrl:
        job.state === 'running' && job.progress?.preview !== undefined
          ? jobPreviewUrl(job.id, job.progress.preview)
          : null,
      aspect: job.settled === undefined ? 1 : job.settled.width / job.settled.height,
    };
  });
}

/** The work of one card: its jobs as one stack, the frame in front and how many more wait behind it (the card's own tile draws it). */
export function workOf(
  cardId: CardId,
  jobs: readonly Job[],
  turnOf: (turnId: TurnId) => TurnSummary | undefined,
  arrivalOf: (jobId: JobId) => number,
): PendingEntry | undefined {
  const stacks = pendingEntries(jobs, `work:${cardId}`, turnOf, arrivalOf);
  const front = stacks.at(-1);
  if (front === undefined) {
    return undefined;
  }
  const behind = stacks.reduce((sum, stack) => sum + stack.more + 1, 0) - 1;
  return { ...front, key: `work:${cardId}`, more: behind };
}

/** `entry` with its place counted from the queue's count of its request (`requestPlace`); the entry itself when the queue knows none. */
export function placed(entry: PendingEntry, turn: QueueTurnProgress | undefined): PendingEntry {
  return turn === undefined ? entry : { ...entry, ...requestPlace(turn, entry.more + 1) };
}
