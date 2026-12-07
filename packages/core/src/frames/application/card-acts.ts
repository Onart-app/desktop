import { cardIdOf, isMainFrame } from '@onart/contracts';

import type { FrameRepository } from './ports.ts';
import type { Frame, FrameId } from '@onart/contracts';

/** What the plans of the card acts read: every row of a card. */
type CardReads = Pick<FrameRepository, 'versionsOf'>;

/** Every row of the card `frame` belongs to, oldest first, whatever its status. */
export const cardRowsOf = (frames: CardReads, frame: Frame): Frame[] =>
  frames.versionsOf(cardIdOf(frame));

/**
 * The version a main hands its card to when it goes alone: its base when that is alive, else the newest alive one;
 * `undefined` when none is. `going` are the rows the same call takes too, which never inherit.
 */
export const heirOf = (
  rows: readonly Frame[],
  main: Frame,
  going: ReadonlySet<FrameId>,
): Frame | undefined => {
  const alive = rows.filter(
    (row) => row.status === 'active' && row.id !== main.id && !going.has(row.id),
  );
  return alive.find((row) => row.id === main.parentId) ?? alive.at(-1);
};

/** The rows a `frames.trash` or a session `frames.purge` takes, and how it takes the mains among them. */
export interface CardPlan {
  /** Every row the act writes, the frames asked for first; each once. */
  readonly ids: FrameId[];
  /** The mains that go alone while another version is alive, with that version: it becomes main first (`passMainTo`). */
  readonly heirs: ReadonlyMap<FrameId, FrameId>;
  /** The rows that go with their whole card (a trash writes `trashedFrom.card` on them, a restore finds them by it). */
  readonly withCard: ReadonlySet<FrameId>;
}

/**
 * The plan of a card act on active rows: the main of a card takes every active version of it (`withCard`), unless
 * `versionOnly`; then it goes alone and hands the card to its heir (`heirOf`), or, with no heir alive, goes as the card (the last
 * alive one). A version goes alone. `named` are the frames asked for; one that is not a candidate (`takes` false) stays in the
 * plan for the act's loop to refuse or skip as before.
 */
export const planCardAct = (
  frames: CardReads,
  named: readonly Frame[],
  versionOnly: boolean,
  takes: (row: Frame) => boolean,
): CardPlan => {
  const ids = new Set<FrameId>(named.map((frame) => frame.id));
  const withCard = new Set<FrameId>();
  const heirs = new Map<FrameId, FrameId>();
  const mains = named.filter((frame) => takes(frame) && isMainFrame(frame));
  if (!versionOnly) {
    for (const main of mains) {
      for (const row of cardRowsOf(frames, main).filter(takes)) {
        ids.add(row.id);
        withCard.add(row.id);
      }
    }
    return { ids: [...ids], heirs, withCard };
  }
  for (const main of mains) {
    const heir = heirOf(cardRowsOf(frames, main), main, ids);
    if (heir === undefined) {
      withCard.add(main.id);
    } else {
      heirs.set(main.id, heir.id);
    }
  }
  return { ids: [...ids], heirs, withCard };
};

/** The plan of `frames.restore` in place: the rows to bring back, and the versions that leave their card on the way. */
export interface RestorePlan {
  readonly ids: FrameId[];
  /** Versions whose card has no active main to take them: each comes back as the main of a card of its own. */
  readonly leaving: ReadonlySet<FrameId>;
}

/** Whether a trashed row went to the trash together with its whole card. */
export const trashedWithCard = (row: Frame): boolean =>
  row.status === 'trashed' && row.trashedFrom?.card === true;

/**
 * The plan of `frames.restore`: the main of a card brings back the rows trashed with it, the main first. A version
 * comes back into its card when the card has an active main, or gets one in this very call; else it leaves for a card of its own.
 * The main is looked at whatever its status, so a retry after a failure midway finishes the card.
 */
export const planRestore = (frames: CardReads, named: readonly Frame[]): RestorePlan => {
  const ids = new Set<FrameId>(named.map((frame) => frame.id));
  for (const main of named.filter(isMainFrame)) {
    for (const row of cardRowsOf(frames, main).filter(trashedWithCard)) {
      ids.add(row.id);
    }
  }
  const leaving = new Set<FrameId>();
  for (const frame of named.filter((one) => !isMainFrame(one) && one.status === 'trashed')) {
    const main = cardRowsOf(frames, frame).find(isMainFrame);
    if (main === undefined || (main.status !== 'active' && !ids.has(main.id))) {
      leaving.add(frame.id);
    }
  }
  return { ids: [...ids], leaving };
};

/** The rows a move takes: the ones that go with their files (the frames asked for first), and the stubs that follow by their rows alone. */
export interface FollowPlan {
  readonly ids: FrameId[];
  readonly stubs: Frame[];
}

/** Which frames asked for take their card along, and which rows of that card travel with their files. */
interface FollowRule {
  readonly expands: (frame: Frame) => boolean;
  readonly along: (row: Frame) => boolean;
}

/**
 * The plan of `frames.move` and of a restore into another project: the frames asked for that `expands` take their
 * card along. The rows that are `along` travel with their files, the other trashed and deleted rows follow by their rows alone
 * (the stubs), so no card is split across two projects.
 */
export const planFollow = (
  frames: CardReads,
  named: readonly Frame[],
  rule: FollowRule,
): FollowPlan => {
  const ids = new Set<FrameId>(named.map((frame) => frame.id));
  const stubs = new Map<FrameId, Frame>();
  for (const frame of named.filter(rule.expands)) {
    for (const row of cardRowsOf(frames, frame)) {
      if (rule.along(row)) {
        ids.add(row.id);
      } else if (row.status !== 'active') {
        stubs.set(row.id, row);
      }
    }
  }
  for (const id of ids) {
    stubs.delete(id);
  }
  return { ids: [...ids], stubs: [...stubs.values()] };
};
