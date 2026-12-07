import type { Job, JobId, JobState, LlmTask, TurnId } from '@onart/contracts';

/** The job states that are still in the queue (not done, failed, cancelled or cached). */
const LIVE_STATES: readonly JobState[] = [
  'running',
  'starting',
  'waiting_gpu',
  'waiting_model',
  'queued',
];

/** Where a job stands in the queue: the one that runs first, then the one about to, then the waiting. */
const STATE_RANK: Readonly<Partial<Record<JobState, number>>> = {
  running: 0,
  starting: 1,
  waiting_gpu: 2,
  queued: 3,
  // a model that is not held waits behind the jobs that can run now
  waiting_model: 4,
};

/** The states of the job that «Зараз» shows. */
const NOW_STATES: readonly JobState[] = ['running', 'starting'];

/** A turn of jobs in the popover, one row a turn: the turn in work in «Зараз», a turn that waits in «Далі» (shown by its next job). */
export interface JobRow {
  kind: 'job';
  /** The turn's id: a turn stands on one row only. */
  key: string;
  scope: 'now' | 'next';
  /** «Зараз»: the job that runs. «Далі»: the turn's job that comes first; it sets the state word. */
  job: Job;
  turnId: TurnId;
  /** The turn's live jobs: in «Зараз» the running one and those that wait, in «Далі» those that wait. */
  count: number;
  /** The turn's live jobs, the one in front first: in «Зараз» the running job, then the waiting ones in their order (the stepper takes frames off the end). */
  jobIds: JobId[];
  /** The words that name the turn: the job's own `prompt` (the studio sends the first line, cut at a word); null for a blank prompt. */
  prompt: string | null;
}

/** A call to the local LLM in the popover: in «Зараз» while it runs or cools down, in «Далі» while it waits for the GPU. */
export interface LlmRow {
  kind: 'llm';
  /** The task's id. */
  key: string;
  scope: 'now' | 'next';
  task: LlmTask;
}

/** One line of the queue popover. */
export type QueueRow = JobRow | LlmRow;

/** The popover's two sections. */
export interface QueueRows {
  /** What the GPU lane holds: the turn whose job runs, else the LLM call that runs or cools down. */
  now: QueueRow | null;
  /** The LLM calls that wait (they run before the frames), then every other turn with jobs to run, by priority, then by age. */
  next: QueueRow[];
}

const rankOf = (job: Job): number => STATE_RANK[job.state] ?? Object.keys(STATE_RANK).length;

/** The job that comes first: the further along its state, then the older. */
const byTurnOrder = (a: Job, b: Job): number =>
  rankOf(a) - rankOf(b) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/**
 * The rows of the queue popover from the jobs that wait or run (each names its turn by its own `prompt`) and the calls
 * to the local LLM. «Зараз» holds what the GPU lane holds: the turn of the one job that runs (running before
 * starting, the older first) as one row of all its live jobs, else the LLM call that runs or cools down. «Далі» starts with the LLM calls that
 * wait, in arrival order, because the scheduler runs them before the queued frames, then holds every other
 * turn that still has a job to run, each once; the highest priority comes first, then the oldest turn. A turn never stands on two rows,
 * so its × takes off all its live jobs. Pure: the caller supplies the data.
 */
export function buildQueueRows(jobs: readonly Job[], llm: readonly LlmTask[] = []): QueueRows {
  const live = jobs.filter((job) => LIVE_STATES.includes(job.state));
  const running = live.filter((job) => NOW_STATES.includes(job.state)).sort(byTurnOrder)[0];

  const byTurn = new Map<TurnId, Job[]>();
  for (const job of live) {
    byTurn.set(job.turnId, [...(byTurn.get(job.turnId) ?? []), job]);
  }
  const promptOf = (job: Job): string | null => job.prompt ?? null;

  const next = [...byTurn.entries()]
    .flatMap(([turnId, group]) => {
      const rest = [...group].sort(byTurnOrder);
      const [head] = rest;
      if (head === undefined || head === running) {
        return [];
      }
      const row: JobRow = {
        key: turnId,
        kind: 'job',
        scope: 'next',
        job: head,
        turnId,
        count: rest.length,
        jobIds: rest.map((job) => job.id),
        prompt: promptOf(head),
      };
      return [
        {
          row,
          priority: Math.max(...rest.map((job) => job.priority)),
          age: group.map((job) => job.createdAt).sort()[0] ?? '',
        },
      ];
    })
    .sort(
      (a, b) =>
        b.priority - a.priority || a.age.localeCompare(b.age) || a.row.key.localeCompare(b.row.key),
    )
    .map(({ row }) => row);

  const holder = llm.find((task) => task.state !== 'waiting');
  const waiting = llm.filter((task) => task.state === 'waiting');
  const llmRow = (task: LlmTask, scope: 'now' | 'next'): LlmRow => ({
    kind: 'llm',
    key: task.id,
    scope,
    task,
  });
  // the lane holds one thing at a time; if a stale event shows both, the LLM call still stands in the list
  const lead = running !== undefined && holder !== undefined ? [llmRow(holder, 'next')] : [];
  // the running job comes first in its turn's order (running before starting, the older first), so it leads the row's jobs
  const turnInWork =
    running === undefined ? [] : [...(byTurn.get(running.turnId) ?? [])].sort(byTurnOrder);
  const nowJob: JobRow | null =
    running === undefined
      ? null
      : {
          kind: 'job',
          key: running.turnId,
          scope: 'now',
          job: running,
          turnId: running.turnId,
          count: turnInWork.length,
          jobIds: turnInWork.map((job) => job.id),
          prompt: promptOf(running),
        };

  return {
    now: nowJob ?? (holder === undefined ? null : llmRow(holder, 'now')),
    next: [...lead, ...waiting.map((task) => llmRow(task, 'next')), ...next],
  };
}
