// The in-memory frame repository's three sides over its rows: the user's own order, the cards (versions of a frame)
// and the shared trash's bookkeeping.

import { AppError, cardIdOf, isMainFrame } from '@onart/contracts';

import type { CardPlace, FrameMove, FrameRepository } from '../application/ports.ts';
import type { Placed } from '../../system/index.ts';
import type { CardId, CollectionId, Frame, FrameId, ProjectId } from '@onart/contracts';

/** The own order of a fake `rows`: the places by frame, the next first place of a project and a project's frames in order. */
export const makePlaces = (rows: readonly Frame[]) => {
  const places = new Map<FrameId, number>();
  /** One above the highest place held in the project (any status), as the SQL statements take it. */
  const firstPlace = (projectId: ProjectId): number =>
    Math.max(
      0,
      ...rows.filter((row) => row.projectId === projectId).map((row) => places.get(row.id) ?? 0),
    ) + 1;
  /** The project's frames, highest place first (a later row first on a tie). */
  const inOwnOrder = (projectId: ProjectId): Frame[] =>
    rows
      .filter((row) => row.projectId === projectId)
      .toReversed()
      .sort((a, b) => (places.get(b.id) ?? 0) - (places.get(a.id) ?? 0));
  const ordering: Pick<
    FrameRepository,
    'listOrder' | 'setPositions' | 'inPositionOrder' | 'inTimeOrder'
  > = {
    inTimeOrder: (ids) =>
      rows
        .filter((row) => ids.includes(row.id))
        .toReversed()
        .map((row) => row.id),
    listOrder: (projectId): Placed<FrameId>[] =>
      inOwnOrder(projectId)
        .filter((row) => row.status === 'active' && isMainFrame(row))
        .map((row) => ({ id: row.id, position: places.get(row.id) ?? 0 })),
    setPositions: (written) => {
      for (const place of written) {
        places.set(place.id, place.position);
      }
    },
    inPositionOrder: (ids) =>
      rows
        .filter((row) => ids.includes(row.id))
        .sort((a, b) => (places.get(a.id) ?? 0) - (places.get(b.id) ?? 0))
        .map((row) => row.id),
  };
  return { places, firstPlace, inOwnOrder, ordering };
};

/** A fake's record of the unfinished file moves by row id (`markMove`, `pendingMove`); an id no row has is `NOT_FOUND`. */
export const moveRecords = <K extends string, M>(
  known: (id: K) => boolean,
  moves: Map<K, M>,
  noun: string,
) => ({
  markMove: (id: K, move: M | undefined): void => {
    if (!known(id)) {
      throw new AppError('NOT_FOUND', `No ${noun} ${id}`, { details: { id } });
    }
    if (move === undefined) {
      moves.delete(id);
    } else {
      moves.set(id, move);
    }
  },
  pendingMove: (id: K): M | undefined => moves.get(id),
});

/** The fake's journal of file moves over its rows: the unfinished moves by frame id and the trashed rows' file names. */
export const trashMovesOver = (
  rows: readonly Frame[],
  moves: Map<FrameId, FrameMove>,
): Pick<FrameRepository, 'markMove' | 'pendingMove' | 'listMoves' | 'trashedNames'> => ({
  trashedNames: () =>
    new Set(
      rows
        .filter((row) => row.status === 'trashed')
        .flatMap((row) => {
          const to = moves.get(row.id)?.to;
          return [row.files.image.win, row.files.sidecar.win, to?.image, to?.sidecar];
        })
        .flatMap((path) => (path === undefined ? [] : [path.toLowerCase()])),
    ),
  ...moveRecords((id) => rows.some((row) => row.id === id), moves, 'frame'),
  listMoves: () =>
    [...moves].flatMap(([id, { to, from }]) => {
      const frame = rows.find((row) => row.id === id);
      return frame === undefined ? [] : [{ frame, to, ...(from === undefined ? {} : { from }) }];
    }),
});

/** The user's marks of a frame: what a card keeps on its main alone. */
type Marks = Pick<Frame, 'vote' | 'favorite' | 'comment'>;

/** `frame` carrying exactly `marks` (an absent vote or favourite is none, an absent comment is `null`, as a row reads). */
const withMarks = (frame: Frame, marks: Marks): Frame => {
  const next: Frame = { ...frame, comment: marks.comment ?? null };
  if (marks.vote === undefined) {
    delete next.vote;
  } else {
    next.vote = marks.vote;
  }
  if (marks.favorite === true) {
    next.favorite = true;
  } else {
    delete next.favorite;
  }
  return next;
};

/**
 * A frame as the fake keeps it: the card columns are the stored row's own (`card`), never the snapshot's, and `versionCount` is
 * never kept. The frame itself when neither carries one, so a fake without versions holds the very objects it was given.
 */
export const storedAs = (frame: Frame, card: Pick<Frame, 'cardId' | 'main'>): Frame => {
  if (
    frame.cardId === undefined &&
    frame.main === undefined &&
    frame.versionCount === undefined &&
    card.cardId === undefined &&
    card.main === undefined
  ) {
    return frame;
  }
  const next = { ...frame };
  delete next.cardId;
  delete next.main;
  delete next.versionCount;
  return {
    ...next,
    ...(card.cardId === undefined ? {} : { cardId: card.cardId }),
    ...(card.main === undefined ? {} : { main: card.main }),
  };
};

/** A row as a read gives it: with how many rows of its status its card holds, when more than one. */
export const withCount = (rows: readonly Frame[], row: Frame): Frame => {
  const card = cardIdOf(row);
  const count = rows.filter((one) => cardIdOf(one) === card && one.status === row.status).length;
  return count > 1 ? { ...row, versionCount: count } : row;
};

/** Every row of a card as a read gives it (`withCount` of each): the card is gathered and counted once, not once a row. */
const cardRead = (rows: readonly Frame[], card: CardId): Frame[] => {
  const group = rows.filter((row) => cardIdOf(row) === card);
  const byStatus = new Map<Frame['status'], number>();
  for (const row of group) {
    byStatus.set(row.status, (byStatus.get(row.status) ?? 0) + 1);
  }
  return group.map((row) => {
    const count = byStatus.get(row.status) ?? 1;
    return count > 1 ? { ...row, versionCount: count } : row;
  });
};

/**
 * The row a new frame is kept as: a version holds no mark and says it is not the main; a main replacing another takes that
 * one's marks (`takes`), else keeps its own.
 */
const newRow = (
  frame: Frame,
  { card, asMain, takes }: { card: CardId; asMain: boolean; takes: Frame | undefined },
): Frame => {
  const kept = storedAs(frame, {
    ...(card === frame.id ? {} : { cardId: card }),
    ...(asMain ? {} : { main: false }),
  });
  if (!asMain) {
    return withMarks(kept, {});
  }
  return takes === undefined ? kept : withMarks(kept, takes);
};

/** The collections' members by collection id: what the SQLite `collection_frames` table keeps. */
export type MemberSets = Map<CollectionId, Set<FrameId>>;

/** A card's collections follow its main: every list that held `from` holds `to` instead, as the repository's statement does. */
const passMembership = (members: MemberSets, from: FrameId, to: FrameId): void => {
  for (const set of members.values()) {
    if (set.delete(from)) {
      set.add(to);
    }
  }
};

/** The row of `id` among `rows`, as the repository finds it. @throws {AppError} `NOT_FOUND`. */
const needRow = (rows: readonly Frame[], id: FrameId): Frame => {
  const row = rows.find((one) => one.id === id);
  if (row === undefined) {
    throw new AppError('NOT_FOUND', `No frame ${id}`, { details: { id } });
  }
  return row;
};

/**
 * The fake's cards over its rows, places and collections: `insert` with a main, `setMain` and `versionsOf` of the repository. A main
 * that replaces another takes its collections with its marks.
 */
export const makeCardRows = (
  rows: Frame[],
  places: Map<FrameId, number>,
  firstPlace: (projectId: ProjectId) => number,
  members: MemberSets,
): Pick<FrameRepository, 'insert' | 'setMain' | 'leaveCard' | 'versionsOf'> & {
  /** The card change a `relocate` with a `card` makes: the repository's own statement, `leaveCard` for a main. */
  placeInCard: (id: FrameId, card: CardPlace) => void;
} => {
  const mainOf = (card: CardId): Frame | undefined =>
    rows.find((row) => cardIdOf(row) === card && isMainFrame(row));
  const replace = (frame: Frame): void => {
    const at = rows.findIndex((row) => row.id === frame.id);
    rows[at] = frame;
  };
  const placeInCard = (id: FrameId, card: CardPlace): void => {
    const row = needRow(rows, id);
    if (!card.main) {
      // a version of the card holds no mark and no place
      replace({ ...withMarks(row, {}), cardId: card.id, main: false });
      places.set(id, 0);
      return;
    }
    const left: Frame = { ...row, cardId: card.id };
    delete left.main;
    replace(left);
    if (!isMainFrame(row)) {
      places.set(id, firstPlace(row.projectId));
    }
  };
  /** The main becomes a version, handing out its place (the marks go with the frame the caller holds). */
  const demote = (main: Frame): number | undefined => {
    const place = places.get(main.id);
    replace({ ...withMarks(main, {}), main: false });
    places.set(main.id, 0);
    return place;
  };
  return {
    insert: (frame, options) => {
      const asMain = options?.asMain !== false;
      const card = cardIdOf(frame);
      const main = mainOf(card);
      if (!asMain && main === undefined) {
        throw new AppError('INVALID_INPUT', `Card ${card} has no main to hold a version of`);
      }
      const takes = asMain ? main : undefined;
      const place = takes === undefined ? undefined : demote(takes);
      places.set(frame.id, asMain ? (place ?? firstPlace(frame.projectId)) : 0);
      rows.push(newRow(frame, { card, asMain, takes }));
      if (takes !== undefined) {
        passMembership(members, takes.id, frame.id);
      }
    },
    setMain: (id) => {
      const row = needRow(rows, id);
      if (isMainFrame(row)) {
        return id;
      }
      const main = mainOf(cardIdOf(row));
      const place = main === undefined ? undefined : demote(main);
      const promoted: Frame = { ...row };
      delete promoted.main;
      replace(main === undefined ? promoted : withMarks(promoted, main));
      places.set(id, place ?? firstPlace(row.projectId));
      if (main !== undefined) {
        passMembership(members, main.id, id);
      }
      return main?.id ?? id;
    },
    leaveCard: (id, cardId) => {
      placeInCard(id, { id: cardId, main: true });
    },
    placeInCard,
    versionsOf: (card) => cardRead(rows, card),
  };
};
