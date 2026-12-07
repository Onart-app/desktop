import { cardIdOf, isMainFrame, passesFavorite, passesVote } from '@onart/contracts';

import type { StudioQueries } from '../../shared/api/index.ts';
import type {
  AuthorKind,
  Frame,
  NoteSummary,
  Project,
  TurnFrameSummary,
  TurnListEntry,
  TurnListPage,
  VoteFilter,
} from '@onart/contracts';
import type { InfiniteData, Query, QueryClient } from '@tanstack/vue-query';

/** The part of a `frames.list` input a cached list is told apart by. */
interface FramesListInput {
  projectId?: string;
  workspaceId?: string;
  trashed?: boolean;
  vote?: VoteFilter;
  /** `true`: the «Обране» list; `false`: the frames not in it. */
  favorite?: boolean;
  /** The collection's list: the frames it holds are the studio's to say. */
  collection?: string;
  author?: AuthorKind;
  /** The search text: which frames match is the studio's to say, as a collection's membership is. */
  query?: string;
}
interface FramesPage {
  items: Frame[];
  nextCursor: string | null;
}
type FramePages = InfiniteData<FramesPage, string | undefined>;
type TurnPages = InfiniteData<TurnListPage, string | undefined>;

/** The input an oRPC query key carries (`[path, { type, input }]`), or undefined for a key of another shape. */
function inputOf(query: Query): unknown {
  const state: unknown = query.queryKey[1];
  return typeof state === 'object' && state !== null && 'input' in state ? state.input : undefined;
}

/**
 * Rewrites a cached query's data through `change`, which answers the same object when nothing changes. A write that changes nothing is
 * skipped: `setQueryData` clears `isInvalidated`, and these lists never go stale by time, so a mark set by `frames.reordered`, a restore or an
 * agent's note would be lost by any vote. When the data does change and the query was marked, the mark is set again, with no fetch: one already on its way must not restart on every event.
 */
function patchQuery<T>(
  queryClient: QueryClient,
  query: Query,
  change: (data: T | undefined) => T | undefined,
): void {
  const before = query.state.data as T | undefined;
  const after = change(before);
  if (after === before) {
    return;
  }
  const wasInvalidated = query.state.isInvalidated;
  queryClient.setQueryData<T>(query.queryKey, after);
  if (wasInvalidated) {
    void queryClient.invalidateQueries({
      queryKey: query.queryKey,
      exact: true,
      refetchType: 'none',
    });
  }
}

/** The infinite `frames.list` queries in the cache, each with the input it was made for. */
function frameLists(queryClient: QueryClient, orpc: StudioQueries) {
  return queryClient
    .getQueryCache()
    .findAll({ queryKey: orpc.frames.list.key({ type: 'infinite' }) })
    .map((query) => ({ query, input: inputOf(query) as FramesListInput | undefined }));
}

/**
 * Whether a list made for `input` holds `frame`: its project, the vote, favourite and author filters, and its status — the
 * trash's list holds the trashed frames, every other list the active ones (a purged frame is in none).
 */
function belongsTo(frame: Frame, input: FramesListInput | undefined): boolean {
  return (
    frame.status === listedStatus(input) &&
    inProject(frame, input) &&
    byVote(frame, input) &&
    byFavorite(frame, input) &&
    byAuthor(frame, input)
  );
}

/**
 * Whether a frame the list does not hold yet may be put into it by the cache. A collection's list is the exception: a frame
 * carries no membership, so only the studio knows who is in; `frame.updated` and `collection.changed` ask the list again.
 */
function arrivesIn(frame: Frame, input: FramesListInput | undefined): boolean {
  return input?.collection === undefined && belongsTo(frame, input);
}

const inProject = (frame: Frame, input: FramesListInput | undefined): boolean =>
  input?.projectId === undefined || input.projectId === frame.projectId;

const byVote = (frame: Frame, input: FramesListInput | undefined): boolean =>
  passesVote(frame.vote, input?.vote);

const byFavorite = (frame: Frame, input: FramesListInput | undefined): boolean =>
  passesFavorite(frame.favorite, input?.favorite);

const byAuthor = (frame: Frame, input: FramesListInput | undefined): boolean =>
  input?.author === undefined || (input.author === 'user') === (frame.author === 'user');

/** The status a list made for `input` holds: the trash's list the trashed frames, every other one the active ones. */
const listedStatus = (input: FramesListInput | undefined): Frame['status'] =>
  input?.trashed === true ? 'trashed' : 'active';

/** Asks every cached frame list and group page again: for a change the lists cannot be patched with (a frame comes back, files go for good). */
export function invalidateFrames(queryClient: QueryClient, orpc: StudioQueries): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: orpc.frames.key() }),
    queryClient.invalidateQueries({ queryKey: orpc.turns.key() }),
  ]);
}

/**
 * A frame as the cached gallery lists hold it (the first list that has it), or undefined. It is what
 * the preview draws the first paint from, before `frames.get` answers.
 */
export function cachedFrame(
  queryClient: QueryClient,
  orpc: StudioQueries,
  id: Frame['id'],
): Frame | undefined {
  for (const { query } of frameLists(queryClient, orpc)) {
    const found = findIn(query.state.data as FramePages | undefined, id);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/** The frame of that id on any page of a cached list, or undefined. */
function findIn(data: FramePages | undefined, id: Frame['id']): Frame | undefined {
  for (const page of data?.pages ?? []) {
    const found = page.items.find((item) => item.id === id);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/**
 * The pages of a list made for `input` after `byId` changed some frames: a changed frame the pages hold is replaced in its place, or
 * leaves when it no longer belongs to the list (the vote, favourite, author or status filter refuses it). The same object when the pages
 * hold none of them. A frame the pages do not hold is never added here.
 */
function framePagesAfter(
  data: FramePages | undefined,
  byId: ReadonlyMap<Frame['id'], Frame>,
  input: FramesListInput | undefined,
): FramePages | undefined {
  if (!data?.pages.some((page) => page.items.some((i) => byId.has(i.id)))) {
    return data;
  }
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.flatMap((item) => {
        const next = byId.get(item.id);
        if (next === undefined) {
          return [item];
        }
        return belongsTo(next, input) ? [next] : [];
      }),
    })),
  };
}

/**
 * Puts changed frames (a vote, a comment, a trash) into every cached gallery list and group page, in place: a frame
 * that no longer belongs to a list (trashed, taken out of «Обране», or unliked in a liked-only list) leaves it, the others
 * are replaced. Lists without any of the frames are left untouched (same object, no re-render). A list a frame now
 * belongs to and does not hold (a frame just disliked, in the cached «Дизлайкнуті») is not patched, since its order and
 * cursor pages are the studio's: it is invalidated, so it is asked again when shown. The trash's list is the
 * exception: it is ordered by when a frame entered it, which the frame carries (`trashedAt`), so a frame just trashed
 * is put where that time places it, first for a fresh trash. The turn feed has no vote filter, so a vote never changes which
 * groups it lists.
 */
export function applyFrameChanges(
  queryClient: QueryClient,
  orpc: StudioQueries,
  frames: readonly Frame[],
): void {
  const byId = new Map(frames.map((frame) => [frame.id, frame]));
  for (const { query, input } of frameLists(queryClient, orpc)) {
    const before = query.state.data as FramePages | undefined;
    const arrivals =
      before === undefined
        ? []
        : frames.filter((f) => arrivesIn(f, input) && findIn(before, f.id) === undefined);
    patchQuery<FramePages>(queryClient, query, (data) => framePagesAfter(data, byId, input));
    const unplaced =
      input?.trashed === true
        ? placeInTrash(queryClient, query, arrivals, (frame) =>
            inWorkspaceOf(queryClient, orpc, frame, input.workspaceId),
          )
        : arrivals;
    if (unplaced.length > 0) {
      // after the patch: a write to the cache clears the mark
      void queryClient.invalidateQueries({
        queryKey: query.queryKey,
        exact: true,
        refetchType: 'none',
      });
    }
  }
  const turnQueries = queryClient
    .getQueryCache()
    .findAll({ queryKey: orpc.turns.list.key({ type: 'infinite' }) });
  for (const query of turnQueries) {
    patchQuery<TurnPages>(queryClient, query, (data) => {
      if (!data?.pages.some((page) => page.items.some((entry) => touches(entry, byId)))) {
        return data;
      }
      return {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.map((entry) => patchEntry(entry, byId)),
        })),
      };
    });
  }
}

/** Whether a trashed frame is a tile of the trash's list that its time places: it carries `trashedAt` and does not fold under a card's main. */
const isTrashTile = (frame: Frame): boolean =>
  frame.trashedAt !== undefined && (isMainFrame(frame) || frame.trashedFrom?.card !== true);

/**
 * Whether `frame` is of the workspace a trash list spans (a frame does not carry its workspace, the cached projects know it). A project
 * they do not know (a deleted one's frame) answers no: the list then asks the studio, whose answer holds the workspace's frames only.
 */
function inWorkspaceOf(
  queryClient: QueryClient,
  orpc: StudioQueries,
  frame: Frame,
  workspaceId: string | undefined,
): boolean {
  if (workspaceId === undefined) {
    return true;
  }
  const projects = queryClient.getQueryData<readonly Project[]>(
    orpc.projects.list.key({ type: 'query' }),
  );
  return projects?.find((project) => project.id === frame.projectId)?.workspaceId === workspaceId;
}

/**
 * Puts each `arrivals` frame into a cached trash list where its `trashedAt` places it (newest first, a tie after the tile that
 * came earlier), and answers the ones it could not place: a frame `holds` does not vouch for, a row folded under a card, or a frame
 * older than every loaded tile while more pages follow, which only the studio's own fetch can place.
 */
function placeInTrash(
  queryClient: QueryClient,
  query: Query,
  arrivals: readonly Frame[],
  holds: (frame: Frame) => boolean,
): Frame[] {
  const unplaced: Frame[] = [];
  for (const frame of arrivals) {
    let placed = false as boolean; // set inside the callback, which the compiler does not follow
    // `patchQuery` keeps the query's invalidation mark, which a plain `setQueryData` would clear
    patchQuery<FramePages>(queryClient, query, (data) => {
      const next =
        holds(frame) && isTrashTile(frame) && data !== undefined
          ? withTrashed(data, frame)
          : undefined;
      placed = next !== undefined;
      return next ?? data;
    });
    if (!placed) {
      unplaced.push(frame);
    }
  }
  return unplaced;
}

/** The pages with `frame` before the first tile that entered the trash no later than it, else last when no page follows; else `undefined`. */
function withTrashed(data: FramePages, frame: Frame): FramePages | undefined {
  const at = frame.trashedAt ?? 0;
  for (const [pageIndex, page] of data.pages.entries()) {
    const index = page.items.findIndex((item) => (item.trashedAt ?? 0) < at);
    if (index !== -1) {
      return withItemAt(data, pageIndex, index, frame);
    }
  }
  const last = data.pages.at(-1);
  return last?.nextCursor !== null
    ? undefined
    : withItemAt(data, data.pages.length - 1, last.items.length, frame);
}

function withItemAt(data: FramePages, pageIndex: number, index: number, frame: Frame): FramePages {
  return {
    ...data,
    pages: data.pages.map((page, i) =>
      i === pageIndex
        ? { ...page, items: [...page.items.slice(0, index), frame, ...page.items.slice(index)] }
        : page,
    ),
  };
}

/** The frames of a feed entry the gallery shows: a generation turn's or an upload's, or the ones a note names. */
function framesOf(entry: TurnListEntry): readonly TurnFrameSummary[] {
  if ('turn' in entry || entry.kind === 'import') {
    return entry.frames;
  }
  return entry.note.frames;
}

function touches(entry: TurnListEntry, byId: ReadonlyMap<Frame['id'], Frame>): boolean {
  return (
    framesOf(entry).some((f) => byId.has(f.id)) ||
    ('turn' in entry && entry.notes.some((note) => note.frames.some((f) => byId.has(f.id))))
  );
}

/** A frame's slice with the vote, favourite and comment of `next`; a trashed frame leaves a generation turn's frames. */
function patchSlice(item: TurnFrameSummary, next: Frame): TurnFrameSummary {
  return { ...item, vote: next.vote, favorite: next.favorite, comment: next.comment ?? null };
}

function patchNote(note: NoteSummary, byId: ReadonlyMap<Frame['id'], Frame>): NoteSummary {
  // a note keeps naming a trashed frame (its thumbnail shows it gone), so only the slice changes
  return {
    ...note,
    frames: note.frames.map((item) => {
      const next = byId.get(item.id);
      return next === undefined ? item : { ...patchSlice(item, next), status: next.status };
    }),
  };
}

/** A group's frames after `byId` changed some: a trashed frame leaves the group, a voted or commented one is patched. */
function patchGroupFrames(
  frames: readonly TurnFrameSummary[],
  byId: ReadonlyMap<Frame['id'], Frame>,
): TurnFrameSummary[] {
  return frames.flatMap((item) => {
    const next = byId.get(item.id);
    if (next === undefined) {
      return [item];
    }
    return next.status === 'active' ? [patchSlice(item, next)] : [];
  });
}

function patchEntry(entry: TurnListEntry, byId: ReadonlyMap<Frame['id'], Frame>): TurnListEntry {
  if ('turn' in entry) {
    return {
      ...entry,
      frames: patchGroupFrames(entry.frames, byId),
      notes: entry.notes.map((note) => patchNote(note, byId)),
    };
  }
  if (entry.kind === 'import') {
    return { ...entry, frames: patchGroupFrames(entry.frames, byId) };
  }
  return { ...entry, note: patchNote(entry.note, byId) };
}

/**
 * Puts a new frame at the top of the cached gallery lists it belongs to (a frame the user or an agent
 * just made), unless a list already holds it. A list with no page yet is left to its first fetch.
 */
export function prependFrame(queryClient: QueryClient, orpc: StudioQueries, frame: Frame): void {
  for (const { query, input } of frameLists(queryClient, orpc)) {
    if (!arrivesIn(frame, input)) {
      continue;
    }
    if (input?.query !== undefined) {
      askAgain(queryClient, query);
      continue;
    }
    patchQuery<FramePages>(queryClient, query, (data) => {
      const first = data?.pages[0];
      if (data === undefined || first === undefined) {
        return data;
      }
      if (data.pages.some((page) => page.items.some((item) => item.id === frame.id))) {
        return data;
      }
      return {
        ...data,
        pages: [{ ...first, items: [frame, ...first.items] }, ...data.pages.slice(1)],
      };
    });
  }
}

/**
 * Rewrites the items of every cached `frames.list` that holds the tile of `main`'s card (an active one: a trashed card has no new
 * version), through `change`, which answers the items that replace the tile (none: it leaves the list). A list without the
 * card is not touched (same object): its pages and cursor are the studio's.
 */
function reviseCardTile(
  queryClient: QueryClient,
  orpc: StudioQueries,
  main: Frame,
  change: (tile: Frame, input: FramesListInput | undefined) => Frame[],
): void {
  const card = cardIdOf(main);
  const isTile = (item: Frame): boolean =>
    item.status === 'active' && isMainFrame(item) && cardIdOf(item) === card;
  for (const { query, input } of frameLists(queryClient, orpc)) {
    if (input?.query !== undefined) {
      // the new main may not match the text the tile did
      if (
        (query.state.data as FramePages | undefined)?.pages.some((page) =>
          page.items.some(isTile),
        ) === true
      ) {
        askAgain(queryClient, query);
      }
      continue;
    }
    patchQuery<FramePages>(queryClient, query, (data) => {
      if (!data?.pages.some((page) => page.items.some(isTile))) {
        return data;
      }
      return {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.flatMap((item) => (isTile(item) ? change(item, input) : [item])),
        })),
      };
    });
  }
}

/**
 * The card's new main takes its tile's place in every cached list, the same place in the same page (the ids change,
 * the place does not; the marks travelled with the main, so the filters judge it as they judged the old one). A list whose
 * filter refuses the new main (another author's version in the user's list) loses the tile; a list without the card is left to
 * its own fetch. `previousId` is not needed: the tile is found by its card.
 */
export function swapMain(queryClient: QueryClient, orpc: StudioQueries, main: Frame): void {
  reviseCardTile(queryClient, orpc, main, (_tile, input) => (belongsTo(main, input) ? [main] : []));
}

/**
 * A list of a search asks the studio again for what the cache cannot judge (a frame came, a card's main changed): the match rule lives in
 * core only. Marks the list stale and reads it now when it is on screen.
 */
function askAgain(queryClient: QueryClient, query: Query): void {
  void queryClient.invalidateQueries({ queryKey: query.queryKey, exact: true });
}

/**
 * A new version that is not the main joins its card's history: its tile only counts it (`versionCount`, the badge's number); a
 * list without the card is left alone.
 */
function countVersion(queryClient: QueryClient, orpc: StudioQueries, version: Frame): void {
  reviseCardTile(queryClient, orpc, version, (tile) => [
    { ...tile, versionCount: (tile.versionCount ?? 1) + 1 },
  ]);
}

/**
 * A frame the studio just made (`frame.created`) goes into the cached lists by what it is: a card of its own on top
 * (`prependFrame`), the first frame of a card its request founded too (a main that is the card's only row); the main of a card that
 * had one replaces the card's tile (`swapMain`); a version that is not the main only adds one to the tile's count.
 */
export function putCreatedFrame(queryClient: QueryClient, orpc: StudioQueries, frame: Frame): void {
  if (cardIdOf(frame) === frame.id || (isMainFrame(frame) && (frame.versionCount ?? 1) <= 1)) {
    prependFrame(queryClient, orpc, frame);
  } else if (isMainFrame(frame)) {
    swapMain(queryClient, orpc, frame);
  } else if (frame.status === 'active') {
    countVersion(queryClient, orpc, frame);
  }
}

/**
 * Follows a `frame.updated` event that carries its frames: they are patched into every loaded page of every cached list
 * (`applyFrameChanges`), so a vote, a star or a comment reads no list. A list the patch cannot settle is asked again, and it is the one
 * case left to a read: a frame that now belongs to a list that does not hold it, where the studio's order and cursor decide the place
 * (a frame just disliked, in the cached «Дизлайкнуті»; a restore), and a collection's list that lacks a changed frame, since membership
 * is the studio's to say.
 */
export function followUpdatedFrames(
  queryClient: QueryClient,
  orpc: StudioQueries,
  frames: readonly Frame[],
): void {
  const lists = frameLists(queryClient, orpc);
  const before = lists.map(({ query }) => ({
    stale: query.state.isInvalidated,
    data: query.state.data as FramePages | undefined,
  }));
  applyFrameChanges(queryClient, orpc, frames);
  for (const [index, { query, input }] of lists.entries()) {
    const was = before[index];
    const unsettled =
      (query.state.isInvalidated && was?.stale !== true) ||
      (input?.collection !== undefined &&
        !frames.every((f) => findIn(was?.data, f.id) !== undefined));
    if (unsettled) {
      void queryClient.invalidateQueries({ queryKey: query.queryKey, exact: true });
    }
  }
}

/**
 * Puts the frames an action answered (a vote, a star) into the cached lists (`applyFrameChanges`) and under their own
 * `frames.get`, so the open preview shows them at once.
 */
export function putChangedFrames(
  queryClient: QueryClient,
  orpc: StudioQueries,
  frames: readonly Frame[],
): void {
  applyFrameChanges(queryClient, orpc, frames);
  for (const frame of frames) {
    queryClient.setQueryData(
      orpc.frames.get.key({ input: { id: frame.id }, type: 'query' }),
      frame,
    );
  }
}
