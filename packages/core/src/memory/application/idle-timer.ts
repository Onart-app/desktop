import { actCause } from '../domain/causes.ts';
import { idleStepAt, nextIdleAt } from '../domain/idle.ts';
import { unloadPart } from './acts.ts';
import { makeBareEngineClock } from './idle-bare.ts';

import type { BareEngineClock } from './idle-bare.ts';
import type { Lane } from './lane.ts';
import type { PartTable, Tracked } from './part-table.ts';
import type { Clock, GpuTurn, MemoryConfig, PartDemand, Timers } from './ports.ts';
import type { MemoryPartKey } from '@onart/contracts';

/** What the idle timer reads and acts with: the clock, the timers, the settings, the demand, the table, the lane and the GPU's turn. */
export interface IdleTimerDeps {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly config: MemoryConfig;
  readonly demand: PartDemand;
  readonly table: PartTable;
  readonly lane: Lane;
  /** The turn the steps wait for: an idle step moves an engine part, so it never runs beside a job. */
  readonly turn: GpuTurn;
}

/** The one timer of the idle steps: armed for the nearest deadline, re-armed after each step and each change. */
export interface IdleTimer {
  arm(): void;
  /** The queue changed (a job queued, started or ended): a bare engine's idle-out counts from now, not from before the job. */
  queueChanged(): void;
  stop(): void;
}

/** The timer's own state: the pending deadline, whether its steps wait for the GPU's turn, whether the service stopped, and the bare engine's clock. */
interface IdleState {
  cancel: (() => void) | undefined;
  turning: boolean;
  stopped: boolean;
  readonly bare: BareEngineClock;
}

/**
 * A part may idle when it is loaded, no job or call uses it, and no queued job needs it. A parked helper idles too, from
 * the moment it was parked: past step 2 it stops waiting for a call and is plain absent.
 */
const mayIdle = (part: Tracked, needed: ReadonlySet<MemoryPartKey>): boolean =>
  (part.res.state === 'loaded' || (part.role === 'llm' && part.parked)) &&
  part.use === null &&
  !needed.has(part.key);

/** Takes the step on the lane: an engine part to RAM or out of memory, the LLM out; the cause is `idle`. */
const stepPart = (deps: IdleTimerDeps, part: Tracked, step: 'to-ram' | 'out'): void => {
  unloadPart(deps, part, {
    to: step === 'out' ? 'none' : 'ram',
    cause: actCause('idle', deps.clock.now().toISOString()),
    stopsEngine: step === 'out',
  });
};

/** The nearest deadline of any part that may idle or of a bare engine, or `undefined` when none may. */
const nearestDue = (deps: IdleTimerDeps, bare: BareEngineClock): number | undefined => {
  const minutes = deps.config.idleMinutes();
  const needed = deps.demand.needed();
  let due = bare.dueAt();
  for (const part of deps.table.all()) {
    if (!mayIdle(part, needed)) {
      continue;
    }
    const at = nextIdleAt({
      lastUseMs: part.lastUseMs,
      minutes,
      role: part.role === 'llm' ? 'llm' : 'engine',
      place: part.res.place,
      placement: part.placement,
    });
    if (at !== undefined && (due === undefined || at < due)) {
      due = at;
    }
  }
  return due;
};

/**
 * Judges every part again and queues the step of each one whose deadline has fallen due: what the turn does. A bare engine
 * that has held nothing for the idle-out time stops, unless a job waits for parts.
 */
const takeDueSteps = (deps: IdleTimerDeps, bare: BareEngineClock): void => {
  const now = deps.clock.now().getTime();
  const bareDue = bare.dueAt();
  const bareFell = bareDue !== undefined && now >= bareDue && deps.demand.needed().size === 0;
  if (bareFell && deps.lane.stopBareEngine()) {
    bare.restart();
  }
  const minutes = deps.config.idleMinutes();
  const needed = deps.demand.needed();
  for (const part of deps.table.all()) {
    if (!mayIdle(part, needed)) {
      continue;
    }
    const step = idleStepAt({
      nowMs: now,
      lastUseMs: part.lastUseMs,
      minutes,
      role: part.role === 'llm' ? 'llm' : 'engine',
      place: part.res.place,
      placement: part.placement,
    });
    if (step !== undefined) {
      stepPart(deps, part, step);
    }
  }
};

/**
 * A deadline has fallen due: the steps wait for the GPU lane's turn (after the running job, before the queued ones) and are
 * judged there, on what the table says then, so a part a job began to use or need meanwhile is left alone. The turn lasts
 * until the steps are done. Until the steps are queued the timer does not arm again; a turn that fails (the studio stopped)
 * leaves the parts as they are, and the next change arms the timer afresh.
 */
function runIdle(deps: IdleTimerDeps, state: IdleState): void {
  state.cancel = undefined;
  state.turning = true;
  void deps.turn
    .run(() => {
      takeDueSteps(deps, state.bare);
      return Promise.resolve({ answer: undefined, settled: deps.lane.drained() });
    })
    .catch(() => undefined) // CANCELLED at the studio's stop: the parts stay as they are
    .finally(() => {
      state.turning = false;
      armWith(deps, state);
    });
}

/** Arms the one timer for the nearest deadline; a deadline already past runs at once. */
function armWith(deps: IdleTimerDeps, state: IdleState): void {
  state.cancel?.();
  state.cancel = undefined;
  if (state.turning || state.stopped) {
    return;
  }
  const due = nearestDue(deps, state.bare);
  if (due !== undefined) {
    state.cancel = deps.timers.after(Math.max(0, due - deps.clock.now().getTime()), () => {
      runIdle(deps, state);
    });
  }
}

/** The idle timer of the memory service: the two idle steps for idle parts, and nothing for a needed one. */
export const makeIdleTimer = (deps: IdleTimerDeps): IdleTimer => {
  const state: IdleState = {
    cancel: undefined,
    turning: false,
    stopped: false,
    bare: makeBareEngineClock(deps),
  };
  return {
    arm: () => {
      armWith(deps, state);
    },
    queueChanged: () => {
      state.bare.restart();
      armWith(deps, state);
    },
    stop: () => {
      state.stopped = true;
      state.cancel?.();
      state.cancel = undefined;
    },
  };
};
