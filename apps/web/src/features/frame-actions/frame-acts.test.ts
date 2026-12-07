import { afterEach, describe, expect, it, vi } from 'vitest';

import { cardIdOf, isMainFrame } from '@onart/contracts';

import { useCardVersions } from '../../entities/frame/index.ts';
import { createStudioQueries } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { useActStore } from '../../shared/lib/index.ts';
import { clearToasts, DISCARD_GRACE_MS, TOAST_TTL_MS, toasts } from '../../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../../testing/fake-gallery.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { until } from '../../testing/until.ts';
import { useApiActions } from './api-actions.ts';
import { useFrameComment } from './use-comment.ts';
import { useDiscardFrames } from './use-discard.ts';
import { useMoveFrames } from './use-move.ts';
import { useOrderFrames } from './use-order.ts';
import { useRemoveVersion } from './use-version.ts';

import type { FakeGallery } from '../../testing/fake-gallery.ts';
import type { MountedHooks } from '../../testing/hook-app.ts';
import type { FrameId, ProjectId } from '@onart/contracts';

const OTHER = 'prj_0000000099' as ProjectId;

/** Every frame act's hook, mounted over a fake gallery of three frames of its first project. */
function build(prepare?: (gallery: FakeGallery) => void) {
  const gallery = makeFakeGallery();
  const home = (gallery.studio.projects[0]?.id ?? '') as ProjectId;
  gallery.frames = [0, 1, 2].map(() => fakeFrame({ projectId: home }));
  prepare?.(gallery);
  const mounted = mountHooks(gallery.studio.client, () => ({
    api: useApiActions(
      (id) => gallery.frames.find((frame) => frame.id === id)?.vote,
      undefined,
      (id) => gallery.frames.find((frame) => frame.id === id)?.favorite === true,
    ),
    move: useMoveFrames(),
    order: useOrderFrames(),
    comment: useFrameComment(),
    removeVersion: useRemoveVersion(),
  }));
  opened.push(mounted);
  return { gallery, home, ids: gallery.frames.map((frame) => frame.id), hooks: mounted.api };
}

type Built = ReturnType<typeof build>;

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
  vi.useRealTimers();
});

/** One step of the journal's boundary (what Ctrl+Z and Ctrl+Shift+Z take); the flip must go through. */
async function flip(direction: 'undo' | 'redo'): Promise<void> {
  expect((await useActStore().flipLatest(direction)).kind).toBe('done');
}

/** One act of the frame group and what the studio is asked by its undo and its redo:. */
interface ActCase {
  name: string;
  /** Changes the gallery before the hooks mount (trashed frames, comments, a second project). */
  prepare?: (gallery: FakeGallery) => void;
  act: (built: Built, id: FrameId) => Promise<unknown>;
  done: (built: Built, id: FrameId) => void;
  undone: (built: Built, id: FrameId) => void;
  redone: (built: Built, id: FrameId) => void;
}

const trashAll = (gallery: FakeGallery): void => {
  gallery.frames = gallery.frames.map((frame) => ({ ...frame, status: 'trashed' as const }));
};
const withComment =
  (comment: string) =>
  (gallery: FakeGallery): void => {
    gallery.frames = gallery.frames.map((frame) => ({ ...frame, comment }));
  };

/** The acts that mark a frame or place it: votes, the star, the trash and its way back, a move, an order. */
const PLACE_CASES: ActCase[] = [
  {
    name: 'a like',
    act: ({ hooks }, id) => hooks.api.like([id]),
    done: ({ gallery }, id) => {
      expect(gallery.calls.vote).toEqual([{ ids: [id], vote: 'like' }]);
    },
    undone: ({ gallery }, id) => {
      expect(gallery.calls.vote.at(-1)).toEqual({ ids: [id], vote: null });
    },
    redone: ({ gallery }, id) => {
      expect(gallery.calls.vote.at(-1)).toEqual({ ids: [id], vote: 'like' });
    },
  },
  {
    name: 'a star of «Обране»',
    act: ({ hooks }, id) => hooks.api.favorite([id]),
    done: ({ gallery }, id) => {
      expect(gallery.calls.favorite).toEqual([{ ids: [id], favorite: true }]);
    },
    undone: ({ gallery }, id) => {
      expect(gallery.calls.favorite.at(-1)).toEqual({ ids: [id], favorite: false });
    },
    redone: ({ gallery }, id) => {
      expect(gallery.calls.favorite.at(-1)).toEqual({ ids: [id], favorite: true });
    },
  },
  {
    name: 'a trash',
    act: ({ hooks }, id) => hooks.api.trash([id]),
    done: ({ gallery }, id) => {
      expect(gallery.calls.trash).toEqual([[id]]);
    },
    undone: ({ gallery }, id) => {
      expect(gallery.calls.restore).toEqual([[id]]);
    },
    redone: ({ gallery }, id) => {
      expect(gallery.calls.trash).toEqual([[id], [id]]);
    },
  },
  {
    name: 'a restore',
    prepare: trashAll,
    act: ({ hooks }, id) => hooks.api.restore([id]),
    done: ({ gallery }, id) => {
      expect(gallery.calls.restore).toEqual([[id]]);
    },
    undone: ({ gallery }, id) => {
      expect(gallery.calls.trash).toEqual([[id]]);
    },
    redone: ({ gallery }, id) => {
      expect(gallery.calls.restore).toEqual([[id], [id]]);
    },
  },
  {
    name: 'a move',
    act: ({ hooks, home }, id) => hooks.move([{ id, from: home }], OTHER),
    done: ({ gallery }, id) => {
      expect(gallery.calls.move).toEqual([{ ids: [id], projectId: OTHER }]);
    },
    undone: ({ gallery, home }, id) => {
      expect(gallery.calls.move.at(-1)).toEqual({ ids: [id], projectId: home });
    },
    redone: ({ gallery }, id) => {
      expect(gallery.calls.move.at(-1)).toEqual({ ids: [id], projectId: OTHER });
    },
  },
  {
    name: 'an order',
    act: ({ hooks, ids }, id) => hooks.order([{ call: { frameIds: [id], to: 'first' }, was: ids }]),
    done: ({ gallery }, id) => {
      expect(gallery.calls.order).toEqual([{ frameIds: [id], to: 'first' }]);
    },
    undone: ({ gallery, ids }, id) => {
      // the frame goes back after the one that stood before it
      expect(gallery.calls.order.at(-1)).toEqual({ frameIds: [id], after: ids[1] });
    },
    redone: ({ gallery }, id) => {
      expect(gallery.calls.order.at(-1)).toEqual({ frameIds: [id], to: 'first' });
    },
  },
];

/** The acts that change what a frame holds: its comment, its versions. */
const HOLD_CASES: ActCase[] = [
  {
    name: 'a comment saved over another',
    prepare: withComment('new'),
    act: ({ hooks }, id) => hooks.comment.save(id, 'new', 'old'),
    done: ({ gallery }, id) => {
      expect(gallery.calls.comment).toEqual([{ id, comment: 'new' }]);
    },
    undone: ({ gallery }, id) => {
      expect(gallery.calls.comment.at(-1)).toEqual({ id, comment: 'old' });
    },
    redone: ({ gallery }, id) => {
      expect(gallery.calls.comment.at(-1)).toEqual({ id, comment: 'new' });
    },
  },
  {
    name: 'a comment deleted',
    prepare: withComment('old'),
    act: ({ hooks }, id) => hooks.comment.remove(id, 'old'),
    done: ({ gallery }, id) => {
      expect(gallery.calls.comment).toEqual([{ id, comment: null }]);
    },
    undone: ({ gallery }, id) => {
      expect(gallery.calls.comment.at(-1)).toEqual({ id, comment: 'old' });
    },
    redone: ({ gallery }, id) => {
      expect(gallery.calls.comment.at(-1)).toEqual({ id, comment: null });
    },
  },
  {
    name: 'a version deleted',
    act: ({ hooks }, id) => hooks.removeVersion({ id, main: false }),
    done: ({ gallery }, id) => {
      expect(gallery.calls.trash).toEqual([[id]]);
    },
    undone: ({ gallery }, id) => {
      expect(gallery.calls.restore).toEqual([[id]]);
    },
    redone: ({ gallery }, id) => {
      expect(gallery.calls.trash).toEqual([[id], [id]]);
    },
  },
];

/** Does one act, undoes it and redoes it, holding what the studio is asked at each step. */
async function walkAct(one: ActCase): Promise<void> {
  const built = build(one.prepare);
  // the order case moves the last frame; the others act on the first
  const id = built.gallery.at(one.name === 'an order' ? 2 : 0).id;
  await one.act(built, id);
  one.done(built, id);
  expect(useActStore().rows).toHaveLength(1);
  // deleting the frame for good kills the row (`framesGone`)
  expect(useActStore().rows.at(-1)?.frames).toContain(id);
  await flip('undo');
  one.undone(built, id);
  expect(useActStore().rows.at(-1)?.state).toBe('undone');
  await flip('redo');
  one.redone(built, id);
  expect(useActStore().rows.at(-1)?.state).toBe('done');
}

describe('the frame acts enter the history with an inverse that calls what it should', () => {
  it.each(PLACE_CASES)('$name', walkAct);
  it.each(HOLD_CASES)('$name', walkAct);
});

describe('a duplicate and its undo', () => {
  /** The ids of the copies the fake studio made, in the order `frames` holds them. */
  const copiesOf = (gallery: FakeGallery, ids: readonly FrameId[]): FrameId[] =>
    gallery.frames.map((frame) => frame.id).filter((id) => !ids.includes(id));

  it('enter the history as one row of the copies: the undo trashes them and the redo restores them, with no new id', async () => {
    const { gallery, ids, hooks } = build();
    const asked = [ids[0], ids[2]] as FrameId[];
    await hooks.api.duplicateFrames(asked);
    const copies = copiesOf(gallery, ids);
    expect(gallery.calls.duplicate).toEqual([asked]);
    expect(copies).toHaveLength(2);
    expect(useActStore().rows).toHaveLength(1);
    // a purge of a copy ends the row, so the row is about the copies and not the originals
    expect(useActStore().rows.at(-1)?.frames).toEqual(copies);
    await flip('undo');
    expect(gallery.calls.trash).toEqual([copies]);
    await flip('redo');
    expect(gallery.calls.restore).toEqual([copies]);
    expect(gallery.calls.duplicate).toHaveLength(1);
  });

  it('records nothing when the studio refuses, and says why in the words of the refusal', async () => {
    const { gallery, ids, hooks } = build((prepared) => {
      prepared.duplicateRefusal = 'unreachable';
    });
    await hooks.api.duplicateFrames([ids[0]] as FrameId[]);
    expect(gallery.frames).toHaveLength(3);
    expect(useActStore().rows).toHaveLength(0);
    expect(toasts.map((toast) => toast.text)).toEqual([
      w().web.shared.lib.conflictLines.unreachable,
    ]);
  });
});

describe('a move and its undo', () => {
  it('leave the lists to the patch and the frame.updated event: no invalidation of every list', async () => {
    const { gallery, home, hooks } = build();
    const spy = vi.spyOn(opened[0]?.queryClient ?? ({} as never), 'invalidateQueries');
    const id = gallery.at(0).id;
    await hooks.move([{ id, from: home }], OTHER);
    await flip('undo');
    const orpc = createStudioQueries(gallery.studio.client);
    const asked = spy.mock.calls.map(([filter]) =>
      JSON.stringify(typeof filter === 'function' ? undefined : filter?.queryKey),
    );
    for (const whole of [orpc.frames.key(), orpc.turns.key(), orpc.projects.list.key()]) {
      expect(asked).not.toContain(JSON.stringify(whole));
    }
  });
});

describe('a walk of the journal', () => {
  it('writes the comment each row replaced on the way back and the one each kept on the way forward', async () => {
    const { gallery, hooks } = build();
    const id = gallery.at(0).id;
    await hooks.comment.save(id, 'A', null);
    await hooks.comment.save(id, 'B', 'A');
    await hooks.comment.save(id, 'C', 'B');
    const store = useActStore();
    const newest = store.rows.at(-1)?.id ?? '';
    const before = gallery.calls.comment.length;
    await store.goTo(null);
    expect(gallery.calls.comment.slice(before)).toEqual([
      { id, comment: 'B' },
      { id, comment: 'A' },
      { id, comment: null },
    ]);
    await store.goTo(newest);
    expect(gallery.calls.comment.slice(before + 3)).toEqual([
      { id, comment: 'A' },
      { id, comment: 'B' },
      { id, comment: 'C' },
    ]);
  });
});

describe('a made main', () => {
  it('goes back to the main that stood before, and forward to the one the undo found', async () => {
    const gallery = makeFakeGallery();
    const home = gallery.studio.projects[0]?.id ?? '';
    const base = fakeFrame({ projectId: home });
    const edit = fakeFrame({ projectId: home, cardId: base.id, main: false });
    gallery.frames = [edit, base];
    const mounted = mountHooks(gallery.studio.client, () =>
      useCardVersions(() => gallery.frames[1]),
    );
    opened.push(mounted);
    await until(() => {
      expect(mounted.api.items.value).toHaveLength(2);
    });
    const mainOfCard = (): string | undefined =>
      gallery.frames.find((frame) => cardIdOf(frame) === base.id && isMainFrame(frame))?.id;
    await mounted.api.makeMain(edit.id);
    expect(mainOfCard()).toBe(edit.id);
    await flip('undo');
    expect(mainOfCard()).toBe(base.id);
    await flip('redo');
    expect(mainOfCard()).toBe(edit.id);
  });
});

describe('the delete of the anonymous session', () => {
  it('cancels its purge on undo, hides again and arms the purge on redo, and the settle makes the row dead', async () => {
    vi.useFakeTimers();
    const gallery = makeFakeGallery();
    const home = gallery.studio.projects[0]?.id ?? '';
    gallery.frames = [fakeFrame({ projectId: home })];
    await gallery.studio.client.anonymous.start({});
    const mounted = mountHooks(gallery.studio.client, () => useDiscardFrames());
    opened.push(mounted);
    const id = gallery.at(0).id;
    mounted.api([id]);
    await flip('undo');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(gallery.calls.purge).toEqual([]);
    await flip('redo');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(gallery.calls.purge).toEqual([{ ids: [id] }]);
    expect(useActStore().rows.at(-1)?.state).toBe('dead');
  });

  it('keeps its own grace past the toast: still undoable at 3 s, final after 12 s', async () => {
    vi.useFakeTimers();
    const gallery = makeFakeGallery();
    const home = gallery.studio.projects[0]?.id ?? '';
    gallery.frames = [fakeFrame({ projectId: home })];
    await gallery.studio.client.anonymous.start({});
    const mounted = mountHooks(gallery.studio.client, () => useDiscardFrames());
    opened.push(mounted);
    const id = gallery.at(0).id;
    mounted.api([id]);
    await vi.advanceTimersByTimeAsync(TOAST_TTL_MS + 1000);
    // the toast is gone, the act is not final
    expect(toasts).toHaveLength(0);
    expect(gallery.calls.purge).toEqual([]);
    expect(useActStore().rows.at(-1)?.state).toBe('done');
    await flip('undo');
    await vi.advanceTimersByTimeAsync(DISCARD_GRACE_MS);
    expect(gallery.calls.purge).toEqual([]);
    await flip('redo');
    await vi.advanceTimersByTimeAsync(DISCARD_GRACE_MS - 1);
    expect(gallery.calls.purge).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(gallery.calls.purge).toEqual([{ ids: [id] }]);
  });
});

describe('a flip that fails', () => {
  it('leaves the row as it was and never shows as done', async () => {
    const { gallery, hooks } = build();
    const id = gallery.at(0).id;
    await hooks.api.trash([id]);
    gallery.trashRefusal = 'in-use';
    const store = useActStore();
    await store.flipLatest('undo');
    await store.flipLatest('redo');
    // the redo's trash is refused: the row stays undone
    expect(store.rows.at(-1)?.state).toBe('undone');
  });
});
