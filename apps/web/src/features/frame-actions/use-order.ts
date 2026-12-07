import { useFrameStore } from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { askOrder } from '../../shared/ui/index.ts';

import type { FrameId, FramesOrderInput } from '@onart/contracts';

/** One call of the user's order and the frames of its section as they stood before it (display order): enough to put them back. */
export interface OrderStep {
  call: FramesOrderInput;
  was: readonly FrameId[];
}

/**
 * The calls that put the `moved` frames back where `was` (a section's frames in display order, before the move) had them: one
 * call per run of neighbours, right after the frame that stood before the run, or before the frame that stood after it when the
 * run began the list. Frames of `moved` that `was` does not hold stay where they are; a list that was all `moved` has nothing to restore.
 */
export function restoreCalls(
  was: readonly FrameId[],
  moved: ReadonlySet<FrameId>,
): FramesOrderInput[] {
  // the runs of neighbouring moved frames, each with the index it began at
  const runs: { from: number; frameIds: FrameId[] }[] = [];
  let open = false;
  for (const [at, id] of was.entries()) {
    if (!moved.has(id)) {
      open = false;
    } else if (open) {
      runs.at(-1)?.frameIds.push(id);
    } else {
      runs.push({ from: at, frameIds: [id] });
      open = true;
    }
  }
  return runs.flatMap(({ from, frameIds }): FramesOrderInput[] => {
    const previous = was[from - 1];
    const next = was[from + frameIds.length];
    if (previous !== undefined) {
      return [{ frameIds, after: previous }];
    }
    return next === undefined ? [] : [{ frameIds, before: next }];
  });
}

/**
 * `frames.order` for the gallery: «На початок» / «У кінець» from the menu and the keys, and a drop of the reorder
 * drag. `(steps)` sends the calls one after another and answers whether the studio took them all (`askOrder`); one toast offers
 * «Скасувати», which puts every step's frames back where `was` had them (`restoreCalls`). Call it in `setup`.
 */
export function useOrderFrames(): (steps: readonly OrderStep[]) => Promise<boolean> {
  const { client } = useStudioApi();
  const send = async (calls: readonly FramesOrderInput[]): Promise<void> => {
    for (const call of calls) {
      await client.frames.order(call);
    }
  };
  return (steps) =>
    askOrder(
      () => send(steps.map((step) => step.call)),
      () => send(steps.flatMap((step) => restoreCalls(step.was, new Set(step.call.frameIds)))),
      steps.flatMap((step) => step.call.frameIds),
    );
}

/**
 * The handlers of the menu rows «На початок» (`to-start`) and «У кінець» (`to-end`) for the plain gallery: the frames go first or
 * last in the project's gallery; the gallery's order (the frame store's) is what «Скасувати» restores. The grouped gallery's call
 * per group is the gallery's own (`edgeCalls`). Call it in `setup`.
 */
export function useOrderHandlers() {
  const order = useOrderFrames();
  const store = useFrameStore();
  const at =
    (to: 'first' | 'last') =>
    (ids: readonly FrameId[]): void => {
      void order([{ call: { frameIds: [...ids], to }, was: [...store.order] }]);
    };
  return { 'to-start': at('first'), 'to-end': at('last') };
}
