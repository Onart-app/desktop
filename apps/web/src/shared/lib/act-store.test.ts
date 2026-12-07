import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HISTORY_DEPTH } from '@onart/contracts';

import { holdActs, recordAct, useActStore } from './act-store.ts';
import { showSide } from './side.ts';

beforeEach(() => {
  setActivePinia(createPinia());
  showSide('normal');
});
afterEach(() => {
  vi.useRealTimers();
});

const noop = (): void => undefined;

/** A store with rows `names`, oldest first, whose flips write `undo x` / `redo x` into the returned `calls`. */
function journal(names: readonly string[]) {
  const calls: string[] = [];
  const act = useActStore();
  const ids = names.map((name) =>
    act.record({
      mark: 'setting',
      label: name,
      undo: () => void calls.push(`undo ${name}`),
      redo: () => void calls.push(`redo ${name}`),
    }),
  );
  return { act, calls, ids };
}

const states = (act: ReturnType<typeof useActStore>): string[] =>
  act.rows.map((row) => `${row.label}:${row.state}`);

describe('the action store', () => {
  it('records rows by the one door, oldest first, and counts every change on the pulse', () => {
    recordAct({ mark: 'setting', label: 'a', undo: noop, redo: noop });
    recordAct({ mark: 'setting', label: 'b', undo: noop, redo: noop });
    expect(useActStore().rows.map((row) => row.label)).toEqual(['a', 'b']);
    expect(useActStore().pulse).toBe(2);
  });

  it('Ctrl+Z walks back through the done rows and Ctrl+Shift+Z forward through the oldest undone', async () => {
    const { act, calls } = journal(['a', 'b', 'c']);
    await act.flipLatest('undo');
    await act.flipLatest('undo');
    expect(states(act)).toEqual(['a:done', 'b:undone', 'c:undone']);
    await act.flipLatest('redo');
    await act.flipLatest('redo');
    expect(await act.flipLatest('redo')).toEqual({ kind: 'none' });
    expect(calls).toEqual(['undo c', 'undo b', 'redo b', 'redo c']);
    expect(states(act)).toEqual(['a:done', 'b:done', 'c:done']);
  });

  it('counts each flip that went on the pulse, and a flip that failed or found nothing not', async () => {
    const act = useActStore();
    act.record({
      mark: 'setting',
      label: 'a',
      undo: () => Promise.reject(new Error('offline')),
      redo: noop,
    });
    expect(act.pulse).toBe(1);
    await act.flipLatest('undo');
    expect(act.pulse).toBe(1);
    await act.flipLatest('redo');
    expect(act.pulse).toBe(1);
  });

  it('flips a press during a running flip after it, and takes the row that stands then', async () => {
    const act = useActStore();
    const order: string[] = [];
    let finish: () => void = noop;
    act.record({ mark: 'setting', label: 'a', undo: () => void order.push('undo a'), redo: noop });
    act.record({
      mark: 'setting',
      label: 'b',
      undo: () =>
        new Promise<void>((resolve) => {
          order.push('undo b start');
          finish = resolve;
        }),
      redo: noop,
    });
    const first = act.flipLatest('undo');
    const second = act.flipLatest('undo');
    expect(order).toEqual(['undo b start']);
    finish();
    await Promise.all([first, second]);
    expect(order).toEqual(['undo b start', 'undo a']);
    expect(states(act)).toEqual(['a:undone', 'b:undone']);
  });

  it('turns a row dead when its hold ends, and a renewed hold keeps it alive', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    const act = useActStore();
    const id = act.record({ mark: 'setting', label: 'a', undo: noop, redo: noop, expires: 2000 });
    act.amend(id, { expires: 5000 });
    act.record({ mark: 'setting', label: 'b', undo: noop, redo: noop, expires: 3500 });
    vi.setSystemTime(4000);
    // b ended at 3500: the press goes past it to a, whose hold was renewed
    expect(await act.flipLatest('undo')).toMatchObject({ kind: 'done', entry: { label: 'a' } });
    expect((await act.flipLatest('undo')).kind).toBe('none');
  });

  it('only flips the row a toast button names, when it is still the row the step takes', async () => {
    const { act, ids } = journal(['a', 'b']);
    expect((await act.flipLatest('undo', ids[0])).kind).toBe('none');
    expect(states(act)).toEqual(['a:done', 'b:done']);
    expect((await act.flipLatest('undo', ids[1])).kind).toBe('done');
  });

  it('drops the rows of the anonymous session and marks a settled row dead', () => {
    const act = useActStore();
    const keep = act.record({ mark: 'setting', label: 'a', undo: noop, redo: noop });
    showSide('session');
    act.record({ mark: 'setting', label: 's', undo: noop, redo: noop });
    act.markDead(keep);
    act.dropSession();
    expect(act.rows).toEqual([]);
    showSide('normal');
    expect(act.rows.map((row) => [row.label, row.state])).toEqual([['a', 'dead']]);
  });

  it('keeps one journal per side: the keys and the list act on the side shown, and depth counts per side', async () => {
    const act = useActStore();
    const calls: string[] = [];
    act.record({ mark: 'setting', label: 'n', undo: () => void calls.push('undo n'), redo: noop });
    showSide('session');
    expect(act.rows).toEqual([]);
    act.record({ mark: 'setting', label: 's', undo: () => void calls.push('undo s'), redo: noop });
    await act.flipLatest('undo');
    expect(calls).toEqual(['undo s']);
    showSide('normal');
    expect(act.rows.map((row) => [row.label, row.state])).toEqual([['n', 'done']]);
    act.setDepth(1);
    act.record({ mark: 'setting', label: 'm', undo: noop, redo: noop });
    expect(act.rows.map((row) => row.label)).toEqual(['m']);
    showSide('session');
    expect(act.rows.map((row) => row.label)).toEqual(['s']);
  });
});

describe('a walk of the boundary', () => {
  it('goes back to a row one flip at a time, newest first, and the base is before every row', async () => {
    const { act, calls, ids } = journal(['a', 'b', 'c', 'd']);
    await act.goTo(ids[1] ?? '');
    expect(calls).toEqual(['undo d', 'undo c']);
    expect(states(act)).toEqual(['a:done', 'b:done', 'c:undone', 'd:undone']);
    await act.goTo(null);
    expect(calls.slice(2)).toEqual(['undo b', 'undo a']);
    expect(states(act)).toEqual(['a:undone', 'b:undone', 'c:undone', 'd:undone']);
  });

  it('goes forward to a grey row oldest first, and back to the newest row brings everything back', async () => {
    const { act, calls, ids } = journal(['a', 'b', 'c', 'd']);
    await act.goTo(null);
    calls.length = 0;
    await act.goTo(ids[2] ?? '');
    expect(calls).toEqual(['redo a', 'redo b', 'redo c']);
    expect(states(act)).toEqual(['a:done', 'b:done', 'c:done', 'd:undone']);
    await act.goTo(ids[3] ?? '');
    expect(states(act)).toEqual(['a:done', 'b:done', 'c:done', 'd:done']);
  });

  it('moves the boundary from a grey row to a lower one', async () => {
    const { act, ids } = journal(['a', 'b', 'c', 'd']);
    await act.goTo(ids[0] ?? '');
    await act.goTo(ids[2] ?? '');
    expect(states(act)).toEqual(['a:done', 'b:done', 'c:done', 'd:undone']);
    await act.goTo(ids[0] ?? '');
    expect(states(act)).toEqual(['a:done', 'b:undone', 'c:undone', 'd:undone']);
  });

  it('releases what each row owns once, as its flip starts, for every row it flips', async () => {
    const act = useActStore();
    const release = vi.fn();
    const ids = ['a', 'b', 'c'].map((label) =>
      act.record({ mark: 'setting', label, undo: noop, redo: noop, release }),
    );
    await act.goTo(null);
    expect(release).toHaveBeenCalledTimes(3);
    // the way back is three more flips, each releasing once more as it starts
    await act.goTo(ids[2] ?? '');
    expect(release).toHaveBeenCalledTimes(6);
  });

  it('steps over a dead row and goes on', async () => {
    const { act, calls, ids } = journal(['a', 'b', 'c']);
    act.markDead(ids[1] ?? '');
    await act.goTo(null);
    expect(calls).toEqual(['undo c', 'undo a']);
    expect(states(act)).toEqual(['a:undone', 'b:dead', 'c:undone']);
    await act.goTo(ids[2] ?? '');
    expect(calls.slice(2)).toEqual(['redo a', 'redo c']);
  });

  it('goes on past a row that turns out dead and answers the last flip that went', async () => {
    const act = useActStore();
    const calls: string[] = [];
    act.record({ mark: 'setting', label: 'a', undo: () => void calls.push('undo a'), redo: noop });
    act.record({
      mark: 'setting',
      label: 'b',
      undo: () => Promise.reject(Object.assign(new Error('gone'), { code: 'NOT_FOUND' })),
      redo: noop,
    });
    act.record({ mark: 'setting', label: 'c', undo: () => void calls.push('undo c'), redo: noop });
    const outcome = await act.goTo(null);
    expect(calls).toEqual(['undo c', 'undo a']);
    expect(outcome).toMatchObject({ kind: 'done', entry: { label: 'a' } });
    expect(states(act)).toEqual(['a:undone', 'b:dead', 'c:undone']);
  });

  it('stops at a passing failure, leaves the boundary at the last flip that went and answers it once', async () => {
    const act = useActStore();
    const calls: string[] = [];
    act.record({ mark: 'setting', label: 'a', undo: () => void calls.push('undo a'), redo: noop });
    act.record({
      mark: 'setting',
      label: 'b',
      undo: () => Promise.reject(new Error('offline')),
      redo: noop,
    });
    act.record({ mark: 'setting', label: 'c', undo: () => void calls.push('undo c'), redo: noop });
    const outcome = await act.goTo(null);
    expect(outcome).toMatchObject({ kind: 'failed', entry: { label: 'b' } });
    expect(calls).toEqual(['undo c']);
    expect(states(act)).toEqual(['a:done', 'b:done', 'c:undone']);
  });

  it('ends at once when its target is gone, or when it has nothing to flip', async () => {
    const { act, calls, ids } = journal(['a', 'b']);
    expect(await act.goTo('act-999')).toEqual({ kind: 'none' });
    expect(await act.goTo(ids[1] ?? '')).toEqual({ kind: 'none' });
    expect(calls).toEqual([]);
  });

  it('is ended by a new act: the walk stops where it stands and the new row cuts the grey tail', async () => {
    const act = useActStore();
    const order: string[] = [];
    let finish: () => void = noop;
    act.record({ mark: 'setting', label: 'a', undo: () => void order.push('undo a'), redo: noop });
    act.record({ mark: 'setting', label: 'b', undo: () => void order.push('undo b'), redo: noop });
    act.record({
      mark: 'setting',
      label: 'c',
      undo: () =>
        new Promise<void>((resolve) => {
          order.push('undo c start');
          finish = resolve;
        }),
      redo: noop,
    });
    const walk = act.goTo(null);
    expect(order).toEqual(['undo c start']);
    act.record({ mark: 'setting', label: 'n', undo: noop, redo: noop });
    finish();
    await walk;
    expect(order).toEqual(['undo c start']);
    // c was rolled back under the row that came after it: it must not stand grey beneath it
    expect(states(act)).toEqual(['a:done', 'b:done', 'n:done']);
  });

  it('is ended by a new act made while it waits its turn behind a flip that runs', async () => {
    const act = useActStore();
    const order: string[] = [];
    let finish: () => void = noop;
    act.record({ mark: 'setting', label: 'a', undo: () => void order.push('undo a'), redo: noop });
    act.record({
      mark: 'setting',
      label: 'b',
      undo: () =>
        new Promise<void>((resolve) => {
          order.push('undo b start');
          finish = resolve;
        }),
      redo: noop,
    });
    const first = act.flipLatest('undo');
    const walk = act.goTo(null);
    act.record({ mark: 'setting', label: 'n', undo: noop, redo: noop });
    finish();
    await Promise.all([first, walk]);
    expect(order).toEqual(['undo b start']);
    expect(states(act)).toEqual(['a:done', 'n:done']);
  });

  it('brings back the row of a redo that ends after a new act: done, directly under the rows recorded since', async () => {
    const act = useActStore();
    let finish: () => void = noop;
    const a = act.record({ mark: 'setting', label: 'a', undo: noop, redo: noop });
    act.record({
      mark: 'setting',
      label: 'b',
      undo: noop,
      redo: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    act.record({ mark: 'setting', label: 'c', undo: noop, redo: noop });
    await act.goTo(a);
    expect(states(act)).toEqual(['a:done', 'b:undone', 'c:undone']);
    const redo = act.flipLatest('redo');
    await Promise.resolve();
    act.record({ mark: 'setting', label: 'n', undo: noop, redo: noop });
    act.record({ mark: 'setting', label: 'm', undo: noop, redo: noop });
    // the cut took the grey rows, a redo still running among them
    expect(states(act)).toEqual(['a:done', 'n:done', 'm:done']);
    finish();
    await redo;
    expect(states(act)).toEqual(['a:done', 'b:done', 'n:done', 'm:done']);
  });
});

describe("a toast's own cancel", () => {
  it('on the boundary row is an ordinary step: the row stays, grey, and the keys bring it back', async () => {
    const { act, calls, ids } = journal(['a', 'b']);
    expect((await act.cancelFromToast(ids[1] ?? '')).kind).toBe('done');
    expect(states(act)).toEqual(['a:done', 'b:undone']);
    expect((await act.flipLatest('redo')).kind).toBe('done');
    expect(calls).toEqual(['undo b', 'redo b']);
  });

  it('on an older act undoes that act alone and takes its row out of the list', async () => {
    const { act, calls, ids } = journal(['a', 'b', 'c']);
    expect((await act.cancelFromToast(ids[0] ?? '')).kind).toBe('done');
    expect(calls).toEqual(['undo a']);
    expect(states(act)).toEqual(['b:done', 'c:done']);
  });

  it('with two toasts on screen, each undoes only its own act, the older first or last', async () => {
    const { act, calls, ids } = journal(['a', 'b', 'c']);
    await act.cancelFromToast(ids[0] ?? '');
    await act.cancelFromToast(ids[2] ?? '');
    expect(calls).toEqual(['undo a', 'undo c']);
    expect(states(act)).toEqual(['b:done', 'c:undone']);
  });

  it('with two toasts on screen, the newer one pressed first leaves the older one its own cancel', async () => {
    const { act, calls, ids } = journal(['a', 'b']);
    await act.cancelFromToast(ids[1] ?? '');
    await act.cancelFromToast(ids[0] ?? '');
    // b was the boundary, then a: both are ordinary steps and stay grey
    expect(calls).toEqual(['undo b', 'undo a']);
    expect(states(act)).toEqual(['a:undone', 'b:undone']);
  });

  it('on a grey or a dead row does nothing', async () => {
    const { act, ids } = journal(['a', 'b']);
    await act.flipLatest('undo');
    act.markDead(ids[0] ?? '');
    expect(await act.cancelFromToast(ids[1] ?? '')).toEqual({ kind: 'none' });
    expect(await act.cancelFromToast(ids[0] ?? '')).toEqual({ kind: 'none' });
    expect(await act.cancelFromToast('act-999')).toEqual({ kind: 'none' });
  });
});

describe('an act held while it runs', () => {
  it('makes a Ctrl+Z pressed meanwhile wait and then undo the row this act recorded, not the row before it', async () => {
    const { act, calls } = journal(['before']);
    let finish: () => void = noop;
    const slow = new Promise<void>((resolve) => {
      finish = resolve;
    });

    const held = holdActs(async () => {
      await slow;
      recordAct({
        mark: 'setting',
        label: 'slow',
        undo: () => void calls.push('undo slow'),
        redo: noop,
      });
    });
    const pressed = act.flipLatest('undo');
    finish();
    await held;
    await pressed;

    expect(calls).toEqual(['undo slow']);
    expect(states(act)).toEqual(['before:done', 'slow:undone']);
  });
});

describe('the depth', () => {
  it('starts at the default, drops the oldest rows at once when it is lowered and holds for the next acts', () => {
    const act = useActStore();
    for (let i = 0; i < HISTORY_DEPTH.default + 3; i += 1) {
      act.record({ mark: 'setting', label: String(i), undo: noop, redo: noop });
    }
    expect(act.rows).toHaveLength(HISTORY_DEPTH.default);
    act.setDepth(HISTORY_DEPTH.min);
    expect(act.rows).toHaveLength(HISTORY_DEPTH.min);
    expect(act.rows.at(-1)?.label).toBe(String(HISTORY_DEPTH.default + 2));
    act.record({ mark: 'setting', label: 'n', undo: noop, redo: noop });
    expect(act.rows).toHaveLength(HISTORY_DEPTH.min);
    act.setDepth(HISTORY_DEPTH.max);
    act.record({ mark: 'setting', label: 'm', undo: noop, redo: noop });
    expect(act.rows).toHaveLength(HISTORY_DEPTH.min + 1);
  });

  it('keeps no row at a depth of 0, not all of them', () => {
    const act = useActStore();
    for (const label of ['a', 'b', 'c']) {
      act.record({ mark: 'setting', label, undo: noop, redo: noop });
    }
    act.setDepth(0);
    expect(act.rows).toHaveLength(0);
    act.record({ mark: 'setting', label: 'd', undo: noop, redo: noop });
    expect(act.rows).toHaveLength(0);
  });
});
