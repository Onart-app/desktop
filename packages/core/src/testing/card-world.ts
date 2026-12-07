import { cardIdOf, isMainFrame } from '@onart/contracts';

import { idOf } from './frame-actions-world.ts';
import { frameOf, setupMove, T1 } from './move-world.ts';

import type { MoveWorld } from './move-world.ts';
import type { Frame } from '@onart/contracts';

/** The fixture of the tests of the card acts: frames on cards, over the move world's fakes. */

/** Frame `n` of project A as a version of the card of frame `root`, made from frame `parent`; the card's main is not it. */
export const versionOf = (
  n: number,
  root: number,
  parent: number,
  over: Partial<Frame> = {},
): Frame => frameOf(n, T1, { cardId: idOf(root), main: false, parentId: idOf(parent), ...over });

/**
 * The move world holding one card: frame 1 (the root and the main), frame 2 made from 1 and frame 3 made from 2, all of project A,
 * with `extra` frames beside.
 */
export const setupCard = (
  options: Parameters<typeof setupMove>[1] = {},
  extra: readonly Frame[] = [],
): MoveWorld =>
  setupMove([frameOf(1, T1), versionOf(2, 1, 1), versionOf(3, 1, 2), ...extra], options);

/** The statuses of frames `ns`, as `<status>/<main or version>` per frame, from the repository. */
export const stateOf = (w: MoveWorld, ...ns: number[]): string[] =>
  ns.map((n) => {
    const row = w.repo.findById(idOf(n));
    return row === undefined ? 'none' : `${row.status}/${isMainFrame(row) ? 'main' : 'version'}`;
  });

/** The card of frame `n`. */
export const cardOf = (w: MoveWorld, n: number): string | undefined => {
  const row = w.repo.findById(idOf(n));
  return row === undefined ? undefined : cardIdOf(row);
};

/** Makes every `moveIn` from or to a path ending with `ending` fail, as a locked file does; the returned call lets it pass again. */
export const lockMoves = (w: MoveWorld, ending: string): (() => void) => {
  const real = w.memory.moveIn.bind(w.memory);
  w.state.files = {
    ...w.memory,
    moveIn: (source, target) =>
      source.endsWith(ending) || target.endsWith(ending)
        ? Promise.reject(new Error('the disk refused'))
        : real(source, target),
  };
  return () => {
    w.state.files = w.memory;
  };
};
