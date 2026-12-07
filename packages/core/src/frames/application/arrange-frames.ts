import { AppError, MAX_ARRANGED_FRAMES } from '@onart/contracts';

import { requireProject } from '../../projects/index.ts';
import { markedFrame } from './frame-lookup.ts';

import type { FrameRepository } from './ports.ts';
import type { EventBus } from '../../events/index.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { Placed } from '../../system/index.ts';
import type { FrameId, FramesArranged, FramesArrangeInput, ProjectId } from '@onart/contracts';

/** What `frames.arrange` needs. */
export interface ArrangeFramesDeps {
  frames: Pick<
    FrameRepository,
    'listOrder' | 'inTimeOrder' | 'setPositions' | 'findById' | 'versionsOf'
  >;
  projects: Pick<ProjectRepository, 'findById'>;
  /** Gets `frames.reordered`. */
  bus: EventBus;
}

/**
 * The frames, in the order they are to stand in, and the places the same frames hold now: the frame at index `i` of `order`
 * takes the `i`-th highest of those places. Only the places that change are returned.
 */
const reseat = (now: readonly Placed<FrameId>[], order: readonly FrameId[]): Placed<FrameId>[] =>
  now.flatMap((held, index) => {
    const next = order[index];
    return next !== undefined && next !== held.id ? [{ id: next, position: held.position }] : [];
  });

/**
 * The project's cards in the order `input` asks for. A named frame that lost its card's main since the `was` was answered stands
 * for the main now (a version took over); one with no place in `now` (trashed, purged or moved since) is skipped, and the
 * undo still puts the others back.
 * @throws {AppError} `INVALID_INPUT` for the time order of more frames than `MAX_ARRANGED_FRAMES`: the answer could not carry them.
 */
const wantedOrder = (
  frames: ArrangeFramesDeps['frames'],
  now: readonly Placed<FrameId>[],
  input: FramesArrangeInput,
): FrameId[] => {
  if ('by' in input) {
    if (now.length > MAX_ARRANGED_FRAMES) {
      throw new AppError(
        'INVALID_INPUT',
        `A project of more than ${String(MAX_ARRANGED_FRAMES)} frames cannot be put back`,
      );
    }
    return frames.inTimeOrder(now.map((place) => place.id));
  }
  const held = new Set(now.map((place) => place.id));
  const standing = input.order.map((id) => {
    const named = held.has(id) ? undefined : frames.findById(id);
    return named === undefined ? id : markedFrame(frames, named).id;
  });
  return [...new Set(standing)].filter((id) => held.has(id));
};

/**
 * Builds the body of `frames.arrange`: gives a project's frames the time order, or puts frames back in an
 * order they had. The frames named take, in the order wanted, the places the same frames hold now (so the set of places is
 * kept, and a frame outside the set stays where it is), and only the places that change are written. `was` lists every frame named
 * in the order it stood in before, not only those that moved, so a frame gone by the undo leaves the others' order whole: sent back
 * as `order` it undoes the call exactly, and so does the undo's undo. Announces `frames.reordered` when something changed. The read
 * and the write have no `await` between them; the caller runs it under the frame actions' lock.
 * @throws {AppError} `NOT_FOUND` for an unknown project, `INVALID_INPUT` as `wantedOrder` says, before any write.
 */
export const makeArrangeFrames =
  ({ frames, projects, bus }: ArrangeFramesDeps) =>
  (input: FramesArrangeInput): FramesArranged => {
    const projectId: ProjectId = input.projectId;
    requireProject(projects, projectId);
    const all = frames.listOrder(projectId);
    const wanted = wantedOrder(frames, all, input);
    // the named frames' own places, highest first: `all` is already in that order
    const named = new Set(wanted);
    const now = all.filter((place) => named.has(place.id));
    const writes = reseat(now, wanted);
    if (writes.length === 0) {
      return { was: [] };
    }
    frames.setPositions(writes);
    bus.publish({ type: 'frames.reordered', data: { projectId } });
    return { was: now.map((place) => place.id) };
  };
