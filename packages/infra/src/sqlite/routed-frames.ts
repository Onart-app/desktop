import { DEFAULT_PAGE } from './frame-repository.ts';
import { mergeLists } from './routing.ts';

import type { Routing } from './routing.ts';
import type { SplitStores } from './split-stores.ts';
import type { Frame } from '@onart/contracts';
import type { FrameFilter, FrameRepository } from '@onart/core';

type FramePage = ReturnType<FrameRepository['list']>;

/**
 * A page cursor of a list asked of both databases: each one's own cursor, a row id or the `p:` cursor of an ordered list (the trash,
 * or the project's own order), which the repository checks (`-` once it has no more, empty at its start).
 */
const MERGED_CURSOR = /^m:(-|\d*|p:-?\d+:\d+):(-|\d*|p:-?\d+:\d+)$/;

const NOTHING: FramePage = { items: [], nextCursor: null };

/** The studio's cursor and the session's in `cursor`: undefined for a database's start, `null` for one with nothing left. */
const cursorsOf = (cursor: string | undefined): (string | undefined | null)[] => {
  const match = cursor === undefined ? null : MERGED_CURSOR.exec(cursor);
  const part = (text: string | undefined): string | undefined | null =>
    text === '-' ? null : text === '' ? undefined : text;
  return match === null ? [cursor, undefined] : [part(match[1]), part(match[2])];
};

const newestFirst = (a: { createdAt: string }, b: { createdAt: string }): boolean =>
  a.createdAt >= b.createdAt;

/** The trash's order over both databases: the frame that entered it last first, as each one lists it. */
const latestTrashedFirst = (a: Frame, b: Frame): boolean =>
  (a.trashedAt ?? 0) >= (b.trashedAt ?? 0);

/**
 * One page of a list asked of both databases, newest first (the trash by when its frames entered it): each is asked for a page, the two are merged and cut at the page
 * size, and each database's cursor is where its share of the cut ends (asked again for exactly that many, since a cursor
 * comes only with a whole page). The page's cursor carries both. A list of one project, thread, turn or workspace never comes
 * here: it is of one database and keeps the repository's own cursors.
 */
const pageOfBoth = (routing: Routing, filter: FrameFilter): FramePage => {
  const limit = filter.limit ?? DEFAULT_PAGE;
  const cursors = cursorsOf(filter.cursor);
  const ask = (stores: SplitStores, cursor: string | undefined, size: number): FramePage =>
    stores.frames.list({ ...filter, cursor, limit: size });
  const sides = routing.every().map((stores, index) => ({ stores, cursor: cursors[index] }));
  const pages = sides.map(({ stores, cursor }) =>
    cursor === null ? NOTHING : ask(stores, cursor, limit),
  );
  const items = mergeLists(
    pages.map((page) => page.items),
    filter.status === 'trashed' ? latestTrashedFirst : newestFirst,
  ).slice(0, limit);
  const next = sides.map(({ stores, cursor }, index) => {
    const page = pages[index] ?? NOTHING;
    const taken = items.filter((frame) => page.items.includes(frame)).length;
    if (cursor === null) {
      return '-';
    }
    if (taken === page.items.length) {
      return page.nextCursor ?? '-';
    }
    return taken === 0 ? (cursor ?? '') : (ask(stores, cursor, taken).nextCursor ?? '-');
  });
  return {
    items,
    nextCursor: next.every((cursor) => cursor === '-') ? null : `m:${next.join(':')}`,
  };
};

/**
 * A page of a list of one database. The cursor it is given may be a merged one (the list was asked of both, and the session
 * ended between two pages): the studio's part of it is the cursor then.
 */
const pageOfOne = (stores: SplitStores, filter: FrameFilter): FramePage => {
  const merged = filter.cursor !== undefined && MERGED_CURSOR.test(filter.cursor);
  const [studio] = cursorsOf(filter.cursor);
  return merged && studio === null
    ? NOTHING
    : stores.frames.list({ ...filter, cursor: merged ? (studio ?? undefined) : filter.cursor });
};

/**
 * The frame repository over both databases. A frame is where its project is; a list that names no project, thread,
 * turn or workspace is asked of both (`pageOfBoth`); `normalOnly` is the studio's alone. A frame whose project is in the
 * other database than the frame is (`frames.move` out of the session) is inserted in the project's and dropped from the
 * other: no transaction spans two databases, so the project's side goes first and a crash between the two leaves a copy of the
 * frame in the session's database, which the purge removes.
 */
export const routeFrames = (routing: Routing): FrameRepository => ({
  insert: (frame, options) => {
    routing.ofProject(frame.projectId).frames.insert(frame, options);
  },
  setMain: (id) => routing.ofFrame(id).frames.setMain(id),
  leaveCard: (id, cardId) => {
    routing.ofFrame(id).frames.leaveCard(id, cardId);
  },
  // a card is in one database, but only the stores know which: the one that holds none answers an empty list
  versionsOf: (cardId) => routing.every().flatMap((stores) => stores.frames.versionsOf(cardId)),
  findById: (id) => routing.first((stores) => stores.frames.findById(id)),
  findActiveByKey: (projectId, key) =>
    routing.ofProject(projectId).frames.findActiveByKey(projectId, key),
  baseNameTaken: (projectId, baseName) =>
    routing.ofProject(projectId).frames.baseNameTaken(projectId, baseName),
  // the anonymous session leaves no trace outside it: its frames never say a model has drawn
  modelsDrawn: (ids) => routing.studio.frames.modelsDrawn(ids),
  update: (frame) => {
    routing.ofFrame(frame.id).frames.update(frame);
  },
  relocate: (frame, card) => {
    const from = routing.ofFrame(frame.id);
    const to = routing.ofProject(frame.projectId);
    if (from === to) {
      to.frames.relocate(frame, card);
      return;
    }
    to.frames.insert(card === undefined ? frame : { ...frame, cardId: card.id }, {
      asMain: card?.main !== false,
    });
    from.frames.drop(frame.id);
  },
  drop: (id) => {
    routing.ofFrame(id).frames.drop(id);
  },
  list: (filter) => {
    const [only, other] = routing.scoped(filter);
    return only === undefined || other !== undefined
      ? pageOfBoth(routing, filter)
      : pageOfOne(only, filter);
  },
  listOrder: (projectId) => routing.ofProject(projectId).frames.listOrder(projectId),
  setPositions: (places) => {
    for (const stores of routing.every()) {
      const mine = places.filter((place) => routing.ofFrame(place.id) === stores);
      if (mine.length > 0) {
        stores.frames.setPositions(mine);
      }
    }
  },
  inTimeOrder: (ids) =>
    routing
      .every()
      .flatMap((stores) =>
        stores.frames.inTimeOrder(ids.filter((id) => routing.ofFrame(id) === stores)),
      ),
  inPositionOrder: (ids) =>
    routing
      .every()
      .flatMap((stores) =>
        stores.frames.inPositionOrder(ids.filter((id) => routing.ofFrame(id) === stores)),
      ),
  listPicked: (filter) => routing.ofProject(filter.projectId).frames.listPicked(filter),
  markMove: (id, move) => {
    routing.ofFrame(id).frames.markMove(id, move);
  },
  pendingMove: (id) => routing.ofFrame(id).frames.pendingMove(id),
  listMoves: () => routing.every().flatMap((stores) => stores.frames.listMoves()),
  trashedNames: () =>
    new Set(routing.every().flatMap((stores) => [...stores.frames.trashedNames()])),
});
