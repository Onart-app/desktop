import { AppError, noRoomToLoad } from '@onart/contracts';

import { actCause, decideRoom, frameFixedRefusal, shouldParkHelper } from '../../memory/index.ts';
import { WORK_MB, needsGate } from '../domain/gpu-gate.ts';
import { keysOf, moveJob, publishGpu, publishQueue } from './scheduler-lane.ts';

import type { EnginePart } from '../../memory/index.ts';
import type { Candidate } from '../domain/scheduling.ts';
import type { Lane } from './scheduler-lane.ts';
import type { JobId, JobWaitingFor } from '@onart/contracts';

// The room gate of the GPU lane: a job waits in `waiting_gpu` until its working room is free;
// the `auto` helper is parked before a frame that is short of room or would run split beside it.

/** The parts of a job's gate, in one place for the gate and the queue status. */
const partsOfNeed = (lane: Lane, id: JobId): readonly EnginePart[] =>
  lane.state.needs.get(id)?.parts ?? [];

/** The working room a job's gate asks for beyond its parts (the need's, `WORK_MB` when the lane holds none). */
const workMbOfNeed = (lane: Lane, id: JobId): number => lane.state.needs.get(id)?.workMb ?? WORK_MB;

/** The gate's verdict for a job on a fresh reading of the room (its own parts are in use). */
const judgeGate = async (lane: Lane, next: Candidate) => {
  const { deps } = lane;
  const room = await deps.memory.room(keysOf(partsOfNeed(lane, next.id)));
  publishGpu(lane, await deps.gpu.read());
  const ask = {
    kind: 'gate',
    floorMb: deps.settings.minFreeVramMb,
    workMb: workMbOfNeed(lane, next.id),
  } as const;
  return { room, ask, verdict: decideRoom(ask, room) };
};

/**
 * Parks the `auto` helper for a frame (cause `room`, `by` the frame's model) when the frame is short of room and
 * the helper's VRAM covers the lack, or would run split beside it (`shouldParkHelper`): no call runs or waits, since a lease
 * holds the lane and so no job starts meanwhile. True when the helper was parked.
 */
const parkHelper = async (
  lane: Lane,
  next: Candidate,
  gate: Awaited<ReturnType<typeof judgeGate>>,
): Promise<boolean> => {
  const { room, ask } = gate;
  if (lane.state.leases.length > 0 || !shouldParkHelper(ask, room)) {
    return false;
  }
  const at = lane.deps.clock.now().toISOString();
  return await lane.deps.memory
    .parkLlm(actCause('room', at, next.model))
    .catch((failure: unknown) => {
      lane.deps.onError(failure, next.id);
      return false;
    });
};

/**
 * Ends a job whose largest part is fixed to VRAM and cannot fit beside the parts on the card: the place never splits and waiting
 * does not mend it, so the job fails with the room's error before it reaches the engine.
 */
const failFixed = (
  lane: Lane,
  next: Candidate,
  refusal: NonNullable<ReturnType<typeof frameFixedRefusal>>,
): void => {
  const { state } = lane;
  if (lane.pending.remove(next.id) === undefined) {
    return; // cancelled while the room was read
  }
  const error = new AppError('GPU_BUSY', noRoomToLoad(refusal.name), {
    details: { reason: 'no-room', room: refusal.room },
  });
  state.needs.delete(next.id);
  state.autoRefused.delete(next.id);
  state.autoLoading.delete(next.id);
  moveJob(lane, next.id, 'failed', { error: error.toPayload() });
  publishQueue(lane);
};

/**
 * Waits for the room gate: `go`, or `wait` after flagging the job `waiting_gpu` with the room that holds
 * it. A job on an engine that runs on the GPU is judged with its own parts in use. When the helper's VRAM is what the frame
 * lacks, the helper is parked and the gate looks again; nothing else is unloaded for it. The gate
 * itself decides only whether the frame waits.
 */
export const passGate = async (lane: Lane, next: Candidate): Promise<boolean> => {
  const { deps } = lane;
  const entry = deps.engineFor(next.model);
  if (!needsGate(entry?.usesGpu ?? false)) {
    return true;
  }
  let gate = await judgeGate(lane, next);
  const refusal = frameFixedRefusal(gate.room);
  if (refusal !== undefined) {
    failFixed(lane, next, refusal);
    return false;
  }
  if (await parkHelper(lane, next, gate)) {
    gate = await judgeGate(lane, next);
  }
  const { verdict } = gate;
  if (verdict.go) {
    return true;
  }
  const waitingFor: JobWaitingFor = { kind: 'room', room: verdict.room };
  if (lane.pending.has(next.id) && lane.pending.markWaiting(next.id)) {
    moveJob(lane, next.id, 'waiting_gpu', { waitingFor });
    publishQueue(lane);
  } else {
    try {
      deps.tracker.waitFor(next.id, waitingFor);
    } catch (failure) {
      deps.onError(failure, next.id);
    }
  }
  return false;
};
