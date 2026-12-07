import { skipToken, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { cardIdOf, isMainFrame } from '@onart/contracts';

import { useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { swapMain } from './cache.ts';
import { frameHead } from './act-detail.ts';
import { recordMainChange } from './main-act.ts';
import { mainOf } from './marks.ts';
import { VERSION_WORDS } from './version-words.ts';

import type { CardId, Frame, FrameId, FrameVersions } from '@onart/contracts';
import type { ComputedRef, MaybeRefOrGetter } from 'vue';

/** The rows of a card that are active: the versions that can be shown, made main and stepped along. Oldest first, as `frames.versions` gives them. */
export function liveVersions(items: readonly Frame[]): Frame[] {
  return items.filter((item) => item.status === 'active');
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
        return [
          ...orpc.frames.versions.key({ type: 'query' }),
          open === undefined ? null : cardIdOf(open),
        ];
      }),
      staleTime: Infinity,
    }),
  );
  const own = computed<FrameVersions | undefined>(() => {
    const open = toValue(frame);
    const data = query.data.value;
    return open !== undefined && data?.cardId === cardIdOf(open) ? data : undefined;
  });
  return own;
}

/**
 * The history of `frame`'s card (`frames.versions`) and the act on it. The events keep it live (`frame.created`,
 * `frame.mainChanged`, `frame.updated` ask it again); while the viewer steps to a frame of another card the old card's answer is not
 * given as this one's. A made main is a row of the action history. Call it in `setup`.
 */
export function useCardVersions(frame: MaybeRefOrGetter<Frame | undefined>): CardVersions {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const own = useCardRows(frame);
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

  return { cardId: computed(() => own.value?.cardId), items, main, marked, makeMain };
}
