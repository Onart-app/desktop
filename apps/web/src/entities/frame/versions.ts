import { skipToken, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { cardIdOf, isMainFrame } from '@onart/contracts';

import { useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { cachedFrame, swapMain } from './cache.ts';
import { frameHead } from './act-detail.ts';
import { recordMainChange } from './main-act.ts';
import { mainOf } from './marks.ts';
import { VERSION_WORDS } from './version-words.ts';

import type { StudioQueries } from '../../shared/api/index.ts';
import type { CardId, Frame, FrameId, FrameVersions, Job } from '@onart/contracts';
import type { QueryClient } from '@tanstack/vue-query';
import type { ComputedRef, MaybeRefOrGetter, Ref } from 'vue';

/** The rows of a card that are active: the versions that can be shown, made main and stepped along. Oldest first, as `frames.versions` gives them. */
export function liveVersions(items: readonly Frame[]): Frame[] {
  return items.filter((item) => item.status === 'active');
}

/** Whether the engine is on `job` now: its live preview is on offer; every other job of the queue waits, whatever the word on its own tile. */
export const isDrawingJob = (job: Job): boolean =>
  job.state === 'running' || job.state === 'starting';

/** The newest live version of a card: the one with the latest `createdAt`, the later row when two share a time; undefined for none. */
export function newestLanded(items: readonly Frame[]): Frame | undefined {
  return liveVersions(items).reduce<Frame | undefined>(
    (newest, row) => (newest === undefined || row.createdAt >= newest.createdAt ? row : newest),
    undefined,
  );
}

/** A card's newest version: the seed its request draws now (the job), else its newest live version (`landed`; undefined while it has none). */
export interface NewestVersion {
  /** The seed of the card's request that the engine draws now. */
  making?: Job;
  /** The card's newest live version. */
  landed: Frame | undefined;
}

/**
 * A card's newest version: its version in the making while its own request draws a seed now (`batch` jobs of `cardId`), else its newest live
 * version. `landed` is always the newest live version, the frame a stage stands on while it shows the version in the making.
 */
export function newestVersion(
  items: readonly Frame[],
  cardId: CardId,
  jobs: readonly Job[],
): NewestVersion {
  const landed = newestLanded(items);
  const making = jobs.find(
    (job) => job.cardId === cardId && job.batch === true && isDrawingJob(job),
  );
  return making === undefined ? { landed } : { making, landed };
}

/** The key of a card's one `frames.versions` entry, whichever version asks (`null`: no frame yet). */
const versionsKey = (orpc: StudioQueries, cardId: CardId | null) => [
  ...orpc.frames.versions.key({ type: 'query' }),
  cardId,
];

/** The card of the gallery's frame `id` and its rows as the cache holds them now, or undefined while either is not known: no call is made. */
export function cachedCardRows(
  queryClient: QueryClient,
  orpc: StudioQueries,
  id: FrameId,
): FrameVersions | undefined {
  const frame = cachedFrame(queryClient, orpc, id);
  return frame === undefined
    ? undefined
    : queryClient.getQueryData<FrameVersions>(versionsKey(orpc, cardIdOf(frame)));
}

/**
 * The card of the frame `id` and its rows as the studio holds them now, from the cache when it has them: what an open of a card reads to
 * find the card's newest version. Rejects when the studio cannot say.
 */
export async function loadCardRows(
  queryClient: QueryClient,
  orpc: StudioQueries,
  id: FrameId,
): Promise<FrameVersions> {
  const frame =
    cachedFrame(queryClient, orpc, id) ??
    (await queryClient.query(orpc.frames.get.queryOptions({ input: { id } })));
  if (frame === undefined) {
    throw new Error(`no frame ${id}`);
  }
  return queryClient.query(
    orpc.frames.versions.queryOptions({
      input: { id },
      queryKey: versionsKey(orpc, cardIdOf(frame)),
      staleTime: Infinity,
    }),
  );
}

/**
 * `version` as the card's main with the marks `previous` (the main until now) held (the vote, «Обране» and the comment travel with
 * the main): what the studio will answer, drawn before it does.
 */
function optimisticMain(version: Frame, previous: Frame): Frame {
  const next = { ...version };
  delete next.main;
  delete next.vote;
  delete next.favorite;
  delete next.comment;
  if (previous.vote !== undefined) {
    next.vote = previous.vote;
  }
  if (previous.favorite !== undefined) {
    next.favorite = previous.favorite;
  }
  if (previous.comment !== undefined) {
    next.comment = previous.comment;
  }
  return next;
}

/** `previous` as a version that holds no marks, as the studio keeps it after it passed the main on. */
function demoted(previous: Frame): Frame {
  const next: Frame = { ...previous, main: false };
  delete next.vote;
  delete next.favorite;
  delete next.comment;
  return next;
}

/**
 * The rows of a card after `id` became its main: the new main wears the old one's marks and the old one is a plain version
 * (the same rows `frames.versions` will answer next). Rows of other cards pass unchanged; `id` not among them changes nothing.
 */
export function passMain(items: readonly Frame[], id: FrameId): Frame[] {
  const chosen = items.find((item) => item.id === id);
  const previous = mainOf(items);
  if (chosen === undefined || previous === undefined || previous.id === id) {
    return [...items];
  }
  return items.map((item) => {
    if (item.id === id) {
      return optimisticMain(item, previous);
    }
    return item.id === previous.id ? demoted(item) : item;
  });
}

/** What `useCardVersions` gives. */
export interface CardVersions {
  /** The open frame's card, once the history has answered for it. */
  cardId: ComputedRef<CardId | undefined>;
  /** Every row of the card, oldest first, trashed and erased ones too (the stubs); empty until the history answers for this frame's card. */
  items: ComputedRef<readonly Frame[]>;
  /** The card's history is being read again (an event asked for it): a frame a job has just made may not be among `items` yet. */
  fetching: Ref<boolean>;
  /** The active main of the card. */
  main: ComputedRef<Frame | undefined>;
  /** The row whose marks (vote, «Обране», comment) the open frame shows: itself, or, on a version that is not main, the card's main, which holds them. */
  marked: ComputedRef<Frame | undefined>;
  /**
   * Makes the active version `id` the card's main (`frames.setMain`): the tiles, the history and the frames' marks follow at once, and a
   * refusal puts them back with a toast. Resolves when the studio has answered; a version that is main already does nothing.
   */
  makeMain: (id: FrameId) => Promise<void>;
}

/** The history `frames.versions` answers for `frame`'s card, once it is this card's (the viewer may step to another card while the old answer is in). */
function useCardRows(frame: MaybeRefOrGetter<Frame | undefined>) {
  const { orpc } = useStudioApi();
  const query = useQuery(
    orpc.frames.versions.queryOptions({
      input: computed(() => {
        const open = toValue(frame);
        return open === undefined ? skipToken : { id: open.id };
      }),
      // one entry per card, whichever version asks: two entries could disagree on the main while the viewer follows it, and it
      // would flip between them for good, each flip cancelling the read that would have settled them
      queryKey: computed(() => {
        const open = toValue(frame);
        return versionsKey(orpc, open === undefined ? null : cardIdOf(open));
      }),
      staleTime: Infinity,
    }),
  );
  const own = computed<FrameVersions | undefined>(() => {
    const open = toValue(frame);
    const data = query.data.value;
    return open !== undefined && data?.cardId === cardIdOf(open) ? data : undefined;
  });
  return { own, fetching: query.isFetching, failed: query.isError };
}

/**
 * The rows of the card of the frame under the pointer (`frames.versions`, the card's one cached entry, asked once for the card), for the
 * hover card's chain of steps. Empty at once for a frame with no parent (nothing was done to it: no read is made), undefined while the
 * answer is on its way, empty again when the read failed (the card then shows no steps rather than wait for ever). Call it in `setup`.
 */
export function useHoveredRows(
  frame: MaybeRefOrGetter<Frame | undefined>,
): ComputedRef<readonly Frame[] | undefined> {
  const { own, failed } = useCardRows(() => {
    const open = toValue(frame);
    return open?.parentId === null ? undefined : open;
  });
  return computed(() => {
    const open = toValue(frame);
    if (open === undefined) {
      return undefined;
    }
    return open.parentId === null ? [] : (own.value?.items ?? (failed.value ? [] : undefined));
  });
}

/**
 * The id of the newest live version of the card of the frame `id` (a gallery tile's frame), once the card's history has answered; undefined
 * before, or with no id. It reads the card's one history entry, so a neighbour asked for ahead is in the cache when it is opened.
 */
export function useNewestLanded(
  id: MaybeRefOrGetter<FrameId | undefined>,
): ComputedRef<FrameId | undefined> {
  const { orpc } = useStudioApi();
  const record = useQuery(
    orpc.frames.get.queryOptions({
      input: computed(() => {
        const asked = toValue(id);
        return asked === undefined ? skipToken : { id: asked };
      }),
    }),
  );
  const { own } = useCardRows(() => record.data.value);
  return computed(() => newestLanded(own.value?.items ?? [])?.id);
}

/**
 * The history of `frame`'s card (`frames.versions`) and the act on it. The events keep it live (`frame.created`,
 * `frame.mainChanged`, `frame.updated` ask it again); while the viewer steps to a frame of another card the old card's answer is not
 * given as this one's. A made main is a row of the action history. Call it in `setup`.
 */
export function useCardVersions(frame: MaybeRefOrGetter<Frame | undefined>): CardVersions {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const { own, fetching } = useCardRows(frame);
  const items = computed<readonly Frame[]>(() => own.value?.items ?? []);
  const main = computed(() => mainOf(items.value));
  const marked = computed(() => {
    const open = toValue(frame);
    return open === undefined || isMainFrame(open) ? open : (main.value ?? open);
  });

  /** Draws the card's rows as `change` gives them, in every history the cache holds of it. */
  function reviseRows(cardId: CardId, change: (rows: readonly Frame[]) => Frame[]): void {
    queryClient.setQueriesData<FrameVersions>({ queryKey: orpc.frames.versions.key() }, (data) =>
      data?.cardId === cardId ? { ...data, items: change(data.items) } : data,
    );
  }

  /** Sets a frame's own record, which the viewer draws its marks from. */
  function putRecord(record: Frame): void {
    queryClient.setQueryData<Frame>(
      orpc.frames.get.queryOptions({ input: { id: record.id } }).queryKey,
      record,
    );
  }

  /** Draws the card as it will be once `id` is main: its rows, the two frames' records and the card's tile. */
  function drawMain(rows: readonly Frame[], id: FrameId, previousId: FrameId | undefined): void {
    const after = passMain(rows, id);
    const chosen = after.find((row) => row.id === id);
    if (chosen === undefined) {
      return;
    }
    reviseRows(cardIdOf(chosen), () => after);
    for (const row of after) {
      if (row.id === id || row.id === previousId) {
        putRecord(row);
      }
    }
    swapMain(queryClient, orpc, chosen);
  }

  /** The studio refused: the card is drawn as it was, the lists and records ask again, and the user is told. */
  function drawBack(rows: readonly Frame[], previous: Frame | undefined): void {
    if (previous !== undefined) {
      reviseRows(cardIdOf(previous), () => [...rows]);
      swapMain(queryClient, orpc, previous);
    }
    void queryClient.invalidateQueries({ queryKey: orpc.frames.versions.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.frames.get.key() });
    showToast({ text: VERSION_WORDS.makeFailed, failed: true });
  }

  async function makeMain(id: FrameId): Promise<void> {
    // a read under way may be older than this press: its answer must not put the old main back, the viewer would flip to it
    await queryClient.cancelQueries({ queryKey: orpc.frames.versions.key() });
    const rows = own.value?.items ?? [];
    const previous = mainOf(rows);
    if (rows.find((row) => row.id === id)?.status !== 'active' || previous?.id === id) {
      return;
    }
    drawMain(rows, id, previous?.id);
    try {
      putRecord(await client.frames.setMain({ id }));
    } catch {
      drawBack(rows, previous);
      return;
    }
    if (previous !== undefined) {
      recordMainChange(client, previous.id, id, frameHead(rows.find((row) => row.id === id)));
    }
  }

  return { cardId: computed(() => own.value?.cardId), items, fetching, main, marked, makeMain };
}
