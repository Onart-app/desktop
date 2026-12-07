import type { Job, JobId, JobState, QueueSpell, QueueTurnProgress, TurnId } from '@onart/contracts';

import type { Clock } from '../../system/index.ts';

/** The states a job counts as live: a spell lasts while one of its jobs is in one of them. */
const LIVE: readonly JobState[] = ['queued', 'waiting_gpu', 'waiting_model', 'starting', 'running'];

/** How many turns the progress lists at most; finished turns go first. */
const TURNS_MAX = 50;

/** The turns to show: beyond the cap, the finished ones go first (oldest first), then the oldest of what is left. */
const keepTurns = (turns: QueueTurnProgress[]): QueueTurnProgress[] => {
  let excess = turns.length - TURNS_MAX;
  const dropped = new Set<QueueTurnProgress>();
  for (const turn of turns) {
    if (excess <= 0) {
      break;
    }
    if (turn.done + turn.failed + turn.cancelled === turn.total) {
      dropped.add(turn);
      excess -= 1;
    }
  }
  const rest = turns.filter((turn) => !dropped.has(turn));
  return rest.slice(Math.max(0, rest.length - TURNS_MAX));
};

/** What the queue shows of its progress: the spell and its turns, both `null` / `[]` when no spell runs. */
export interface SpellView {
  readonly spell: QueueSpell | null;
  readonly turns: QueueTurnProgress[];
}

/** The spell of the whole queue: begun by an enqueue while none is live, ended when none is live again. */
export interface Spell {
  /** Counts a queued job in the spell, beginning one when none is live. */
  readonly add: (job: Job) => void;
  /** The progress now, from the jobs' own states; a spell with nothing live is ended here and reads `null`. */
  readonly view: () => SpellView;
}

/**
 * Builds the spell. It keeps no state past its end and no row: the counts come from the states of the jobs it
 * counted, so a retry is not counted twice, a cached frame never enters, and a cancel or a clear lands in `cancelled`.
 * @param clock Stamps the start of a spell.
 * @param lookup Reads a counted job's state now (the job repository).
 */
export const makeSpell = (clock: Clock, lookup: (id: JobId) => Job | undefined): Spell => {
  let startedAt: string | undefined;
  /** The counted jobs and their turns, in arrival order. */
  const counted = new Map<JobId, TurnId>();
  const stateOf = (id: JobId): JobState | undefined => lookup(id)?.state;
  const anyLive = (): boolean =>
    [...counted.keys()].some((id) => {
      const state = stateOf(id);
      return state !== undefined && LIVE.includes(state);
    });
  const end = (): void => {
    startedAt = undefined;
    counted.clear();
  };
  return {
    add: (job) => {
      if (startedAt !== undefined && !anyLive()) {
        end();
      }
      startedAt ??= clock.now().toISOString();
      counted.set(job.id, job.turnId);
    },
    view: () => {
      if (startedAt === undefined) {
        return { spell: null, turns: [] };
      }
      if (!anyLive()) {
        end();
        return { spell: null, turns: [] };
      }
      const turns = new Map<TurnId, QueueTurnProgress>();
      const spell = { startedAt, total: 0, done: 0, failed: 0, cancelled: 0 };
      for (const [id, turnId] of counted) {
        const state = stateOf(id);
        if (state === undefined) {
          continue;
        }
        const turn = turns.get(turnId) ?? { turnId, total: 0, done: 0, failed: 0, cancelled: 0 };
        const counts = { ...turn, total: turn.total + 1 };
        if (state === 'done' || state === 'failed' || state === 'cancelled') {
          turns.set(turnId, { ...counts, [state]: turn[state] + 1 });
          spell[state] += 1;
        } else {
          turns.set(turnId, counts);
        }
        spell.total += 1;
      }
      return { spell, turns: keepTurns([...turns.values()]) };
    },
  };
};
