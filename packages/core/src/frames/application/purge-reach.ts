import { cardIdOf } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';
import { makeVolumeCheck } from './volumes.ts';

import type { VolumeState } from './volumes.ts';
import type { FrameFiles, FrameRepository } from './ports.ts';
import type {
  CardId,
  Frame,
  FrameId,
  FramesPurgeInput,
  FramesPurgeRefused,
} from '@onart/contracts';

/** What telling a reachable frame from an unreachable one reads: the disk, and the journal of moves. */
export interface ReachDeps {
  readonly files: Pick<FrameFiles, 'exists'>;
  readonly frames: Pick<FrameRepository, 'pendingMove'>;
}

/**
 * The frames a delete cannot take now, by why: `absent` lie on a volume that is not there, `unreadable` on one that did not answer,
 * `unsettled` wait for a move to be put back. A frame with a file on an unreadable volume is only `unreadable`, whatever its other files say.
 */
interface Reach {
  readonly absent: Set<FrameId>;
  readonly unreadable: Set<FrameId>;
  readonly unsettled: Set<FrameId>;
  /** The frames with a file (at the row's place, a recorded move's `to`, a waiting move's `from`) on a volume that is there: `forget` would orphan it. */
  readonly onDrive: Set<FrameId>;
}

/**
 * Sorts the frames among `plan` that a delete must not take. `absent`: a file of the frame, or of a move its row records, lies on a volume
 * that is not there (a drive unplugged, a share off); `unreadable`: such a file lies on a volume that could not be read (the file may
 * well be there). `unsettled`: the frame's earlier move still waits to be put back while every
 * drive is there (a step of the move or of its undo failed). A delete reads a missing file as already gone, so it must not run for
 * either: the file comes back with the drive, or the next start's reconcile puts it back, and the row would no longer name it.
 */
const reachOf = async (
  { files, frames }: ReachDeps,
  plan: readonly { readonly frame: Frame }[],
): Promise<Reach> => {
  const isThere = makeVolumeCheck(files);
  const reach: Reach = {
    absent: new Set(),
    unreadable: new Set(),
    unsettled: new Set(),
    onDrive: new Set(),
  };
  for (const { frame } of plan) {
    const move = frames.pendingMove(frame.id);
    const waiting = move?.from;
    // a mark's `to` counts with or without `from`: the start move's own mark (no `from`) may have carried a file there already
    const paths = [
      frame.files.sidecar.win,
      frame.files.image.win,
      ...(move === undefined ? [] : [move.to.image, move.to.sidecar]),
      ...(waiting === undefined ? [] : [waiting.image, waiting.sidecar]),
    ];
    const states = new Set<VolumeState>();
    for (const path of paths) {
      const state = await isThere(path);
      states.add(state);
      if (state === 'present') {
        reach.onDrive.add(frame.id);
      }
    }
    if (states.has('unreadable')) {
      reach.unreadable.add(frame.id);
    } else if (states.has('absent')) {
      reach.absent.add(frame.id);
    } else if (waiting !== undefined) {
      reach.unsettled.add(frame.id);
    }
  }
  return reach;
};

/** A refusal with a typed `reason` and the frames it is about. */
const refusal = (reason: FramesPurgeRefused['reason'], ids: readonly FrameId[], line: string) => {
  const details: Omit<FramesPurgeRefused, 'reason'> = { ids: [...ids] };
  return conflictRefusal(reason, `${String(ids.length)} frame(s) ${line}`, details);
};

/** The refusal of a delete that would leave files behind with no row: `ids` are the frames whose drive is not there. */
const unreachableRefusal = (ids: readonly FrameId[]) =>
  refusal('unreachable', ids, 'lie on a drive that is not there: nothing was deleted');

/** The refusal of a delete that could not tell whether a drive is there: `ids` are the frames on it, and nothing may be forgotten or deleted. */
const unreadableRefusal = (ids: readonly FrameId[]) =>
  refusal('unreadable', ids, 'lie on a drive that could not be read: nothing was changed');

/** The refusal for frames whose move waits to be put back on a drive that is there: the next start settles it, no row may be forgotten. */
const unsettledRefusal = (ids: readonly FrameId[]) =>
  refusal('unsettled', ids, 'wait for a move to be put back: nothing was changed');

/** Throws the refusal of the lost frames: those on a drive that could not be read first, then those on one that is not there (`forget` is their way out), else those waiting. */
const refuseLost = ({ absent, unreadable, unsettled }: Reach): void => {
  if (unreadable.size > 0) {
    throw unreadableRefusal([...unreadable]);
  }
  if (absent.size > 0) {
    throw unreachableRefusal([...absent]);
  }
  if (unsettled.size > 0) {
    throw unsettledRefusal([...unsettled]);
  }
};

/**
 * Lets `frames.purge { forget }` take only frames with no file on a drive that is there (the row's place, a waiting move's `from` and
 * `to`): forgetting the row of a file that is there would orphan it. A frame with a file on a drive that could not be read is refused
 * `unreadable` (the file may be there), one waiting for its move to be put back on drives that are all there `unsettled`, any other frame with a file on a drive that is there `reachable` (also one whose waiting move's `to` is
 * on a drive that is not there while its `from` file is on one that is); nothing is forgotten then.
 * @throws {AppError} `CONFLICT` (`unreadable`, `unsettled` or `reachable`, `ids`).
 */
export const refuseForgetReachable = async (
  deps: ReachDeps,
  plan: readonly { readonly frame: Frame }[],
): Promise<void> => {
  const { absent, unreadable, unsettled, onDrive } = await reachOf(deps, plan);
  if (unreadable.size > 0) {
    throw unreadableRefusal([...unreadable]);
  }
  if (unsettled.size > 0) {
    throw unsettledRefusal([...unsettled]);
  }
  const rest = plan.map(({ frame }) => frame.id).filter((id) => !absent.has(id) || onDrive.has(id));
  if (rest.length > 0) {
    throw refusal('reachable', rest, 'lie on a drive that is there: their records stay');
  }
};

/**
 * Refuses to call `frame` purged when a volume of `paths` is gone now: a delete reads a missing file as already gone, so one made
 * while a drive went off deleted nothing. Asked after the deletes; the row then stays as it was and the purge is retried.
 * @throws {AppError} `CONFLICT` (`unreachable` or `unreadable`, `ids`).
 */
export const refuseVanishedVolume = async (
  files: Pick<FrameFiles, 'exists'>,
  frame: Pick<Frame, 'id'>,
  paths: readonly string[],
): Promise<void> => {
  const isThere = makeVolumeCheck(files);
  for (const path of paths) {
    const state = await isThere(path);
    if (state !== 'present') {
      throw (state === 'absent' ? unreachableRefusal : unreadableRefusal)([frame.id]);
    }
  }
};

/**
 * The part of a purge plan that can run now. A frame whose drive is not there, or whose move waits to be put back, is refused with the
 * others (`CONFLICT` `unreadable`, `unreachable` or `unsettled`, `ids`, before anything is deleted) when its ids were named; `all` leaves it in the
 * trash, as it leaves a frame a job reads, and its card keeps its main (`stuck`: the cards of the frames left; `left`: the frames on
 * a drive that is not there, `unreadable`: those on a drive that could not be read, `waiting`: those whose move waits, for the answer).
 * @throws {AppError} `CONFLICT` (`unreadable`, `unreachable`, `unsettled`) for named ids.
 */
export const reachablePart = async <T extends { readonly frame: Frame }>(
  deps: ReachDeps,
  plan: readonly T[],
  input: FramesPurgeInput,
): Promise<{
  readonly plan: T[];
  readonly stuck: Set<CardId>;
  readonly left: FrameId[];
  readonly unreadable: FrameId[];
  readonly waiting: FrameId[];
}> => {
  const reach = await reachOf(deps, plan);
  const lost = (id: FrameId): boolean =>
    reach.absent.has(id) || reach.unreadable.has(id) || reach.unsettled.has(id);
  if (!('all' in input)) {
    refuseLost(reach);
  }
  return {
    left: [...reach.absent],
    unreadable: [...reach.unreadable],
    waiting: [...reach.unsettled],
    plan: plan.filter(({ frame }) => !lost(frame.id)),
    stuck: new Set(plan.filter(({ frame }) => lost(frame.id)).map(({ frame }) => cardIdOf(frame))),
  };
};

/**
 * Refuses a project's delete while files of its frames lie on a volume that could not be read (`unreadable`) or is not there
 * (`unreachable`) or wait for a move to be put back (`unsettled`), before anything is deleted.
 * @throws {AppError} `CONFLICT` (`unreadable`, `unreachable`, `unsettled`, `ids`).
 */
export const refuseUnreachableDeletion = async (
  deps: ReachDeps,
  plan: readonly { readonly frame: Frame }[],
): Promise<void> => {
  refuseLost(await reachOf(deps, plan));
};
