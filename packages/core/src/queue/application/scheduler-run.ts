import { TERMINAL_JOB_STATES } from '@onart/contracts';

import { actCause } from '../../memory/index.ts';
import { decideRecovery, exitCause } from '../domain/recovery.ts';
import { applySwitch, markNoReload, park, parkIfMissing } from './scheduler-load.ts';
import { isRemote, moveJob, partsFor, publishQueue } from './scheduler-lane.ts';

import type { Recovery } from '../domain/recovery.ts';
import type { Candidate } from '../domain/scheduling.ts';
import type { JobOutcome } from './ports.ts';
import type { Lane, Need } from './scheduler-lane.ts';
import type { ErrorPayload, JobId, JobState } from '@onart/contracts';

/** The error of a job whose run threw something `RunJob` should have caught. */
const UNEXPECTED: ErrorPayload = { code: 'INTERNAL', message: 'The job failed unexpectedly' };

/** `signal.aborted` read afresh: an `await` since the last check may have let `cancel` abort. */
const isAborted = (signal: AbortSignal): boolean => signal.aborted;

/** The states a pause takes a job back from: the engine had begun it, so its attempt is given back. */
const BEGUN: readonly JobState[] = ['starting', 'running'];

/**
 * Ends a run whose signal was aborted. A pause puts the job back in the queue in its old place, waiting: its attempt not
 * counted, no error (a cancel that came after the pause, or a stop, wins and ends it `cancelled`). A job that already ended
 * keeps its row.
 */
const settleAborted = (lane: Lane, candidate: Candidate): void => {
  const { id } = candidate;
  if (lane.state.current?.ending !== 'pause' || lane.state.stopped) {
    moveJob(lane, id, 'cancelled');
    return;
  }
  const at = lane.deps.jobs.findById(id)?.state;
  if (at !== undefined && BEGUN.includes(at)) {
    if (!moveJob(lane, id, 'queued', { undoAttempt: true })) {
      return;
    }
  } else if (at !== 'queued' && at !== 'waiting_gpu') {
    return;
  }
  lane.pending.add(candidate);
};

/** The need of a job the lane holds; a job it does not hold (swept meanwhile) has none to wait for. */
const needOf = (lane: Lane, id: JobId): Need | undefined => lane.state.needs.get(id);

/**
 * Parks a failed job in `waiting_model` for its parts; nothing in memory is reloaded for it. False for a job
 * that names no part: no load is what it waits for, and any next change of memory would run it again, its engine starting by
 * itself, so it is to fail.
 */
const parkFailed = (lane: Lane, need: Need): boolean => {
  need.reloadOk = false;
  need.parts = partsFor(lane, need.candidate.id, need.parts); // the run may have named other keys than the queue did
  if (need.parts.length === 0) {
    return false;
  }
  park(lane, need, need.parts);
  return true;
};

/**
 * Out of memory with an attempt left: every engine part moves VRAM → RAM (nothing is released), the `auto` helper is parked,
 * and the job goes back to `queued` in its old place. True when the job's state is settled here; false when it is to fail.
 */
const offloadAndRetry = async (
  lane: Lane,
  candidate: Candidate,
  signal: AbortSignal,
): Promise<boolean> => {
  const { id } = candidate;
  const cause = actCause('recovery', lane.deps.clock.now().toISOString());
  // each step on its own: a refused offload must not keep the helper's VRAM, or the retry fails the same way
  try {
    await lane.deps.memory.offloadAll(cause);
  } catch (failure) {
    lane.deps.onError(failure, id);
  }
  try {
    // the `auto` helper gives its VRAM too, unless a call waits for it; a helper placed `vram` or `ram` stays
    if (lane.state.leases.length === 0) {
      await lane.deps.memory.parkLlm(cause);
    }
  } catch (failure) {
    lane.deps.onError(failure, id);
  }
  if (isAborted(signal)) {
    settleAborted(lane, candidate); // a cancel, a stop or a pause landed during the recovery
    return true;
  }
  if (!moveJob(lane, id, 'queued')) {
    return false;
  }
  lane.pending.add(candidate);
  return true;
};

/**
 * A sticky CUDA error or a dropped engine (`by`): the engine process stops, its parts leave memory with cause `engine-exit`,
 * and the job waits in `waiting_model`; the queued jobs behind it are told not to reload.
 */
const exitEngine = async (
  lane: Lane,
  need: Need,
  by: 'cuda' | 'crash',
  signal: AbortSignal,
): Promise<boolean> => {
  const { candidate } = need;
  try {
    await lane.deps.engineFor(candidate.model)?.engine.stop();
  } catch (failure) {
    lane.deps.onError(failure, candidate.id);
  }
  markNoReload(lane); // first: the exit's news reaches the sweep at once, and nothing may reload under it
  lane.deps.memory.engineStopped(by);
  if (isAborted(signal)) {
    settleAborted(lane, candidate);
    return true;
  }
  return parkFailed(lane, need);
};

/**
 * Settles a failed run by its recovery: out of memory with an attempt left is offloaded and retried; a
 * sticky CUDA error or an engine dropped under the running job exits the engine; a part the graph found missing waits. True when the job's state is settled here;
 * false when it is to fail (anything else, or a recovery that needs a need the lane no longer holds).
 */
const recover = async (
  lane: Lane,
  candidate: Candidate,
  { how, error }: { how: Recovery; error: ErrorPayload },
  signal: AbortSignal,
): Promise<boolean> => {
  if (how === 'offload') {
    return await offloadAndRetry(lane, candidate, signal);
  }
  const need = needOf(lane, candidate.id);
  if (need === undefined) {
    return false;
  }
  if (how === 'exit') {
    return await exitEngine(lane, need, exitCause(error), signal);
  }
  return how === 'wait' && parkFailed(lane, need);
};

/**
 * Ends a failed run: an aborted job is `cancelled`, also one aborted while its engine recovers. Otherwise
 * the recovery decides (`recover`); a job it does not settle is `failed` with the error as the API shows it.
 */
const concludeFailure = async (
  lane: Lane,
  candidate: Candidate,
  error: ErrorPayload,
  signal: AbortSignal,
): Promise<void> => {
  const { id } = candidate;
  if (signal.aborted) {
    settleAborted(lane, candidate);
    return;
  }
  const row = lane.deps.jobs.findById(id);
  const attempts = row?.attempts ?? Infinity;
  const ran = row?.state === 'running';
  // a remote job's failure is final: a paid call is never repeated, and its failure says nothing of the local engine or memory
  const how =
    lane.state.stopped || isRemote(lane, candidate.model)
      ? 'fail'
      : decideRecovery({ error, attempts, ran });
  const settled = await recover(lane, candidate, { how, error }, signal);
  if (!settled) {
    moveJob(lane, id, 'failed', { error });
  }
};

/** Runs `run`, turning a throw into a `failed` outcome (the loop never dies on one job). */
const runSafely = async (
  lane: Lane,
  candidate: Candidate,
  signal: AbortSignal,
): Promise<JobOutcome> => {
  try {
    return await lane.deps.run(candidate.id, signal);
  } catch (error) {
    lane.deps.onError(error, candidate.id);
    return { kind: 'failed', error: UNEXPECTED };
  }
};

/** Forgets a job the lane no longer holds (it ended): its need, its refusal and its auto load. */
const forgetEnded = (lane: Lane, id: JobId): void => {
  const state = lane.deps.jobs.findById(id)?.state;
  if (state !== undefined && TERMINAL_JOB_STATES.includes(state)) {
    lane.state.needs.delete(id);
    lane.state.autoRefused.delete(id);
  }
};

/**
 * Runs one job on the GPU lane: marks its engine as used, hands it to `RunJob` with an abort signal that `cancel` and
 * `stop` pull, and concludes the outcome. A job's need is kept while it lives in the lane.
 */
export const execute = async (lane: Lane, candidate: Candidate): Promise<void> => {
  const { state, pending } = lane;
  const need = needOf(lane, candidate.id);
  if (need !== undefined) {
    need.parts = partsFor(lane, candidate.id, need.parts); // a switch flipped while it was queued changes what its graph loads
  }
  if (parkIfMissing(lane, candidate.id)) {
    return; // a part left memory while the gate was read: the job waits for it, it does not run
  }
  pending.remove(candidate.id);
  const controller = new AbortController();
  state.current = { id: candidate.id, controller, ending: undefined };
  publishQueue(lane);
  await applySwitch(lane, candidate.id, controller.signal); // a job whose parts were already held applies its switch here
  const outcome = await runSafely(lane, candidate, controller.signal);
  if (outcome.kind === 'failed') {
    await concludeFailure(lane, candidate, outcome.error, controller.signal);
  } else if (outcome.kind === 'paused') {
    settleAborted(lane, candidate);
  }
  state.current = undefined; // only now: a status that shows an idle lane has no job half-concluded
  forgetEnded(lane, candidate.id);
  publishQueue(lane);
};
