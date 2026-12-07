import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';

import { frameRef } from './draft-logic.ts';
import { keepDraft, studioDraftSeam } from './draft-persist.ts';
import { useDraftStore } from './draft-store.ts';
import { FRAME, memorySeam, OTHER, placeOf, settle, WS_A, WS_B, WS_S } from './draft-harness.ts';

import type { WorkspaceId } from '@onart/contracts';

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('keepDraft', () => {
  it('restores what the studio holds for the workspace and writes the draft after a pause in its changes', async () => {
    const studio = memorySeam({
      [WS_A]: { prompt: 'a fox', idea: 'in snow', seed: '42', seedFixed: true },
    });
    const draft = useDraftStore();
    const stop = keepDraft(studio.seam, () => placeOf(WS_A));
    expect(draft.waiting).toBe(true);
    await settle(0);
    expect(draft.waiting).toBe(false);
    expect(draft).toMatchObject({ prompt: 'a fox', idea: 'in snow', seed: '42', seedFixed: true });
    // what was only restored is not written back
    await settle();
    expect(studio.writes).toEqual([]);

    draft.prompt = 'a fox on a hill';
    await settle(200);
    expect(studio.writes).toEqual([]);
    await settle(300);
    expect(studio.writes).toHaveLength(1);
    expect(studio.writes[0]).toMatchObject({
      workspaceId: WS_A,
      leaving: false,
      draft: { prompt: 'a fox on a hill', idea: 'in snow' },
    });
    stop();
  });

  it('brings back the gallery frames and the base, never an imported file’s picture or the session’s, in a named input too', async () => {
    const studio = memorySeam();
    const draft = useDraftStore();
    const stop = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);
    draft.assign({
      refs: [
        frameRef(FRAME),
        { kind: 'asset', id: 'ast_000000000c', name: 'x.png', thumb: 'blob:x' },
        { ...frameRef(OTHER), session: true },
      ],
      images: {
        control: [frameRef(FRAME)],
        style: [{ kind: 'asset', id: 'ast_000000000c', name: 'x.png', thumb: 'blob:x' }],
      },
      base: true,
    });
    // a tile pressed in the edit stays pressed after a reload
    draft.ratioPicked = true;
    await settle();
    stop();
    expect(studio.held.get(WS_A)).toMatchObject({
      refs: [FRAME],
      images: { control: [FRAME] },
      base: true,
      ratioPicked: true,
    });

    setActivePinia(createPinia());
    const again = useDraftStore();
    const stopAgain = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);
    expect(again.refs.map((one) => one.id)).toEqual([FRAME]);
    expect(again.images.control?.map((one) => one.id)).toEqual([FRAME]);
    expect(again.images.style ?? []).toEqual([]);
    expect(again.base).toBe(true);
    expect(again.ratioPicked).toBe(true);
    stopAgain();
  });

  it('keeps one draft per workspace: the one that goes is written before the next replaces it, and each comes back', async () => {
    const studio = memorySeam({ [WS_B]: { prompt: 'in B', negative: 'blur' } });
    const draft = useDraftStore();
    const place = ref<WorkspaceId | null>(WS_A);
    const stop = keepDraft(studio.seam, () => placeOf(place.value));
    await settle(0);

    draft.prompt = 'in A, not yet written';
    await nextTick();
    place.value = WS_B;
    // the change that was waiting for its pause is written to A at once
    expect(studio.held.get(WS_A)).toMatchObject({ prompt: 'in A, not yet written' });
    expect(draft.waiting).toBe(true);
    await settle(0);
    expect(draft).toMatchObject({ prompt: 'in B', negative: 'blur', waiting: false });

    place.value = WS_A;
    await settle(0);
    expect(draft.prompt).toBe('in A, not yet written');
    expect(draft.negative).toBe('');
    // B's draft was not touched by A's words
    await settle();
    expect(studio.held.get(WS_B)).toEqual({ prompt: 'in B', negative: 'blur' });
    stop();
  });

  it('keeps what the user typed while the studio was being asked, and writes it', async () => {
    const studio = memorySeam({ [WS_A]: { prompt: 'stored' } });
    const draft = useDraftStore();
    const stop = keepDraft(studio.seam, () => placeOf(WS_A));
    draft.prompt = 'typed at once';
    await settle(0);
    expect(draft.prompt).toBe('typed at once');
    await settle();
    expect(studio.held.get(WS_A)).toMatchObject({ prompt: 'typed at once' });
    stop();
  });

  it('leaves the panel alone and writes nothing where the studio cannot be asked', async () => {
    const studio = memorySeam({ [WS_A]: { prompt: 'stored' } });
    studio.state.fail = true;
    const draft = useDraftStore();
    const stop = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);
    expect(draft.waiting).toBe(false);

    draft.prompt = 'typed';
    await settle();
    window.dispatchEvent(new Event('pagehide'));
    expect(studio.writes).toEqual([]);
    expect(studio.held.get(WS_A)).toEqual({ prompt: 'stored' });
    stop();
  });

  it('waits for a workspace to be known, then reads its draft', async () => {
    const studio = memorySeam({ [WS_A]: { prompt: 'stored' } });
    const draft = useDraftStore();
    const place = ref<WorkspaceId | null>(null);
    const stop = keepDraft(studio.seam, () => placeOf(place.value));
    await settle();
    expect(draft.waiting).toBe(true);

    place.value = WS_A;
    await settle(0);
    expect(draft).toMatchObject({ prompt: 'stored', waiting: false });
    stop();
  });

  it('writes the last change as the page goes away, on the write meant to outlive it', async () => {
    const studio = memorySeam();
    const draft = useDraftStore();
    const stop = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);

    draft.prompt = 'just before a reload';
    await nextTick();
    window.dispatchEvent(new Event('pagehide'));

    expect(studio.writes).toHaveLength(1);
    expect(studio.writes[0]).toMatchObject({
      leaving: true,
      draft: { prompt: 'just before a reload' },
    });
    stop();
  });
});

describe('keepDraft: each workspace keeps its own panel', () => {
  /** The studio's seam, a draft store and a place the test moves; each read the seam answers is counted. */
  function shown(initial: Parameters<typeof memorySeam>[0] = {}) {
    const studio = memorySeam(initial);
    let reads = 0;
    const read = studio.seam.read;
    studio.seam.read = (workspaceId) => {
      reads += 1;
      return read(workspaceId);
    };
    const draft = useDraftStore();
    const place = ref(placeOf(WS_A));
    const stop = keepDraft(studio.seam, () => place.value);
    const go = async (id: WorkspaceId, session = false): Promise<void> => {
      place.value = placeOf(id, session);
      await settle(0);
    };
    return { studio, draft, place, go, stop, reads: () => reads };
  }

  it('shows each of two workspaces and the session as it was left, after any order of switches, with no second read', async () => {
    const { studio, draft, go, stop, reads } = shown();
    await settle(0);
    draft.assign({ negative: 'in A' });
    draft.prompt = 'a fox';
    await go(WS_B);
    draft.prompt = 'a cat';
    await go(WS_S, true);
    // the session starts clean: nothing of A or B
    expect(draft).toMatchObject({ prompt: '', negative: '' });
    draft.prompt = 'secret';
    draft.assign({ loras: [{ name: 'x.safetensors', strength: 1 }] });
    const readsBefore = reads();

    await go(WS_A);
    expect(draft).toMatchObject({ prompt: 'a fox', negative: 'in A', loras: [] });
    await go(WS_S, true);
    expect(draft).toMatchObject({ prompt: 'secret' });
    expect(draft.loras).toHaveLength(1);
    await go(WS_B);
    expect(draft).toMatchObject({ prompt: 'a cat', negative: '' });
    await go(WS_A);
    expect(draft.prompt).toBe('a fox');

    expect(reads()).toBe(readsBefore);
    await settle();
    expect(studio.held.get(WS_A)).toMatchObject({ prompt: 'a fox', negative: 'in A' });
    expect(studio.held.get(WS_B)).toMatchObject({ prompt: 'a cat' });
    expect(JSON.stringify([...studio.held.values()])).not.toContain('secret');
    expect([...studio.held.keys()]).not.toContain(WS_S);
    stop();
  });

  it('keeps the session’s panel while it is folded and forgets it at its end; the next session starts clean', async () => {
    const { draft, go, stop } = shown({ [WS_A]: { prompt: 'before' } });
    await settle(0);
    await go(WS_S, true);
    draft.prompt = 'secret';
    await go(WS_A);
    draft.prompt = 'changed in A';
    await go(WS_S, true);
    expect(draft.prompt).toBe('secret');

    await go(WS_A);
    draft.forget(WS_S);
    await go(WS_S, true);
    expect(draft.prompt).toBe('');
    stop();
  });

  it('writes nothing of the session, the pagehide flush included, and reads the studio only for a workspace it never opened', async () => {
    const { studio, draft, go, stop } = shown({ [WS_A]: { prompt: 'before', idea: 'old' } });
    await settle(0);
    await go(WS_S, true);
    draft.prompt = 'secret';
    draft.idea = 'secret idea';
    await settle();
    draft.prompt = 'secret again';
    window.dispatchEvent(new Event('pagehide'));
    expect(studio.writes).toEqual([]);

    await go(WS_A);
    expect(draft).toMatchObject({ prompt: 'before', idea: 'old' });
    draft.negative = 'after';
    await settle();
    expect(JSON.stringify(studio.writes)).not.toContain('secret');
    stop();
  });

  it('reads a workspace again when it was put aside before its draft came', async () => {
    const { draft, place, go, stop } = shown({ [WS_B]: { prompt: 'in B' } });
    await settle(0);
    place.value = placeOf(WS_B);
    place.value = placeOf(WS_A);
    await settle(0);
    expect(draft.prompt).toBe('');

    await go(WS_B);
    expect(draft.prompt).toBe('in B');
    stop();
  });

  it('writes the change that waited for its pause before the session shows', async () => {
    const { studio, draft, go, stop } = shown();
    await settle(0);
    draft.prompt = 'before the session';
    await nextTick();
    await go(WS_S, true);
    expect(studio.held.get(WS_A)).toMatchObject({ prompt: 'before the session' });
    draft.prompt = 'secret';
    await settle();
    expect(studio.writes).toHaveLength(1);
    stop();
  });
});

describe('keepDraft in the anonymous session', () => {
  it('reads and writes nothing, even where the studio cannot be asked', async () => {
    const studio = memorySeam();
    studio.state.fail = true;
    const stop = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);
    stop();

    studio.state.fail = false;
    setActivePinia(createPinia());
    const anonymousDraft = useDraftStore();
    const stopAnonymous = keepDraft(studio.seam, () => placeOf(WS_S, true));
    await settle();
    expect(anonymousDraft.prompt).toBe('');
    expect(studio.writes).toEqual([]);
    stopAnonymous();
  });
});

describe('studioDraftSeam', () => {
  /** A client of `draft.get | set` that keeps what it is given and can be made to fail. */
  function fakeClient() {
    const calls: { name: string; input: unknown }[] = [];
    const state = { failSet: false, answer: null as object | null };
    const client = {
      draft: {
        get: (input: unknown) => {
          calls.push({ name: 'get', input });
          return Promise.resolve(state.answer);
        },
        set: (input: unknown) => {
          calls.push({ name: 'set', input });
          return state.failSet ? Promise.reject(new Error('down')) : Promise.resolve({});
        },
      },
    };
    return { client: client as never, calls, state };
  }

  it('reads a workspace’s draft without the fields the studio left undefined, and none as null', async () => {
    const { client, state } = fakeClient();
    const seam = studioDraftSeam(client);
    expect(await seam.read(WS_A)).toBeNull();

    state.answer = { prompt: 'a fox', negative: undefined };
    expect(await seam.read(WS_A)).toEqual({ prompt: 'a fox' });
  });

  it('writes one after another, through the client that outlives the page when leaving, and survives a failed write', async () => {
    const normal = fakeClient();
    const leaving = fakeClient();
    const seam = studioDraftSeam(normal.client, leaving.client);
    const draft = { prompt: 'x' } as never;

    normal.state.failSet = true;
    await seam.write(WS_A, draft, false);
    normal.state.failSet = false;
    await seam.write(WS_B, draft, false);
    await seam.write(WS_A, draft, true);

    expect(normal.calls.map((call) => (call.input as { workspaceId: string }).workspaceId)).toEqual(
      [WS_A, WS_B],
    );
    expect(leaving.calls).toHaveLength(1);
  });

  it('lets the leaving write land after a write still in flight', async () => {
    const order: string[] = [];
    let release: () => void = () => undefined;
    let started: () => void = () => undefined;
    const inFlight = new Promise<void>((resolve) => {
      started = resolve;
    });
    const slow = {
      draft: {
        get: () => Promise.resolve(null),
        set: () =>
          new Promise<object>((resolve) => {
            release = () => {
              order.push('normal');
              resolve({});
            };
            started();
          }),
      },
    };
    const leaving = {
      draft: {
        get: () => Promise.resolve(null),
        set: () => {
          order.push('leaving');
          return Promise.resolve({});
        },
      },
    };
    const seam = studioDraftSeam(slow, leaving);
    const draft = { prompt: 'x' } as never;

    const first = seam.write(WS_A, draft, false);
    const last = seam.write(WS_A, draft, true);
    await inFlight;
    release();
    await Promise.all([first, last]);

    expect(order).toEqual(['normal', 'leaving']);
  });
});
