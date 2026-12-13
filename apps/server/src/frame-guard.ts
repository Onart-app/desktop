import type { RouterContext } from './router-context.ts';
import type { makeFrameActions, MoveGallery, UpdateGate } from '@onart/core';

/** What tells a frame action that it puts a frame into the anonymous session: the session's scope and the update's door. */
export interface SessionDoor {
  readonly updating: UpdateGate;
  /** Whether an id (a project, a frame) belongs to the anonymous session. */
  readonly hidden: (id: string) => boolean;
}

/**
 * Runs `work` behind the update's door when `intoSession` holds: a frame put into the anonymous session is work the update's stop
 * would end (`CONFLICT` `updating` while the act copies and stops); one that goes into a normal project is let through.
 */
export const whileSessionFills = <T>(
  door: Pick<SessionDoor, 'updating'>,
  intoSession: boolean,
  work: () => Promise<T>,
): Promise<T> => (intoSession ? door.updating.guard(work) : work());

/** The frame actions as the router calls them: `purgeProject`, `trashProject`, `endTombstone` and `exclusive` are the project delete's, the workspace removal's and relocate's own, behind their guard. */
type RoutedFrameActions = Omit<
  ReturnType<typeof makeFrameActions>,
  'purgeProject' | 'trashProject' | 'endTombstone' | 'exclusive'
>;

/**
 * Frame actions change `files` and the index, so none runs while the gallery moves (`CONFLICT` `moving`): vote, favourite,
 * trash, restore (also into another project), move between projects, order, duplicate, crop (and the canvas a crop draws on), purge, comment, the pick of a card's main and a version's release into a card of its own. A new action of
 * `makeFrameActions` is a type error here until it is guarded. A duplicate of a session frame and a move into the session add a
 * session frame: they pass the update's door too, as `frames.import` does.
 */
export const guardFrameActions = (
  actions: ReturnType<typeof makeFrameActions>,
  move: MoveGallery,
  door: SessionDoor,
): RoutedFrameActions => ({
  voteFrames: (input) => move.guard(() => actions.voteFrames(input)),
  favoriteFrames: (input) => move.guard(() => actions.favoriteFrames(input)),
  trashFrames: (input) => move.guard(() => actions.trashFrames(input)),
  restoreFrames: (input) => move.guard(() => actions.restoreFrames(input)),
  moveFrames: (input) =>
    move.guard(() =>
      whileSessionFills(door, door.hidden(input.projectId), () => actions.moveFrames(input)),
    ),
  orderFrames: (input) => move.guard(() => actions.orderFrames(input)),
  duplicateFrames: (input) =>
    move.guard(() =>
      whileSessionFills(
        door,
        input.ids.some((id) => door.hidden(id)),
        () => actions.duplicateFrames(input),
      ),
    ),
  cropFrame: (input) => move.guard(() => actions.cropFrame(input)),
  cropCanvas: (input) => move.guard(() => actions.cropCanvas(input)),
  cropCheck: (input) => move.guard(() => actions.cropCheck(input)),
  arrangeFrames: (input) => move.guard(() => actions.arrangeFrames(input)),
  purgeFrames: (input) => move.guard(() => actions.purgeFrames(input)),
  commentFrame: (input) => move.guard(() => actions.commentFrame(input)),
  setMainFrame: (input) => move.guard(() => actions.setMainFrame(input)),
  detachFrame: (input) => move.guard(() => actions.detachFrame(input)),
});

/** `guardFrameActions` over the router's own gallery-move guard, update door and anonymous scope. */
export const guardedFramesOf = (
  { galleryMove, updating, scope }: Pick<RouterContext, 'galleryMove' | 'updating' | 'scope'>,
  actions: ReturnType<typeof makeFrameActions>,
): RoutedFrameActions =>
  guardFrameActions(actions, galleryMove, { updating, hidden: (id) => scope.hidden(id) });
