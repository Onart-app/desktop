import { w } from '../../i18n/index.ts';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { until } from '../../../testing/until.ts';
import { useConnectionStore } from '../../api/index.ts';
import { ActRefused, showSide, useActStore, useNotificationStore } from '../../lib/index.ts';
import {
  clearToasts,
  dismissToast,
  flipLatestAct,
  goToAct,
  holdToast,
  releaseToast,
  runToastAction,
  showToast,
  toasts,
  TOAST_TTL_MS,
  undoToast,
} from './toasts.ts';

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
});
afterEach(() => {
  clearToasts();
  showSide('normal');
  vi.useRealTimers();
});

describe('toasts', () => {
  it('shows a toast and closes it after its time', () => {
    showToast({ text: 'Saved' });
    expect(toasts.map((t) => t.text)).toEqual(['Saved']);
    vi.advanceTimersByTime(1999);
    expect(toasts).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(toasts).toHaveLength(0);
  });

  it('closes a toast with an undo or a button after the same two seconds', () => {
    showToast({
      mark: 'setting',
      text: 'Frame in trash',
      undo: () => undefined,
      redo: () => undefined,
    });
    showToast({ text: 'Model', action: { label: 'Show', run: () => undefined } });
    vi.advanceTimersByTime(1999);
    expect(toasts).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(toasts).toHaveLength(0);
  });

  it('stops the clock while the pointer is on a toast and starts it again in full when it leaves', () => {
    const id = showToast({
      mark: 'setting',
      text: 'Model deleted',
      undo: () => undefined,
      redo: () => undefined,
    });
    vi.advanceTimersByTime(TOAST_TTL_MS - 1000);
    holdToast(id);
    vi.advanceTimersByTime(60_000);
    expect(toasts).toHaveLength(1);
    releaseToast(id);
    vi.advanceTimersByTime(TOAST_TTL_MS - 1);
    expect(toasts).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(toasts).toHaveLength(0);
  });

  it('runs the undo once and closes the toast', () => {
    const undo = vi.fn();
    const id = showToast({ mark: 'setting', text: 'Frame in trash', undo, redo: vi.fn() });
    undoToast(id);
    undoToast(id);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(toasts).toHaveLength(0);
  });

  it('runs the button beside the undo, closes the toast and settles the act, which stays done', () => {
    const undo = vi.fn();
    const run = vi.fn();
    const settle = vi.fn();
    const id = showToast({
      mark: 'setting',
      text: 'Frame moved',
      undo,
      redo: vi.fn(),
      settle,
      beside: { label: 'Show', run },
    });
    runToastAction(id);
    expect([run.mock.calls.length, undo.mock.calls.length, settle.mock.calls.length]).toEqual([
      1, 0, 1,
    ]);
    expect(toasts).toHaveLength(0);
  });

  it('settles a toast once when it goes without its undo: by time, by ×, or pushed out — never after the undo', () => {
    const settle = vi.fn();
    showToast({
      mark: 'setting',
      text: 'Frame deleted',
      undo: () => undefined,
      redo: () => undefined,
      settle,
    });
    vi.advanceTimersByTime(TOAST_TTL_MS);
    expect(settle).toHaveBeenCalledTimes(1);

    const closed = vi.fn();
    dismissToast(showToast({ text: 'Frame deleted', settle: closed }));
    dismissToast(9999);
    expect(closed).toHaveBeenCalledTimes(1);

    const pushed = vi.fn();
    showToast({ text: 'Pushed', settle: pushed });
    for (const text of ['2', '3', '4']) {
      showToast({ text });
    }
    expect(pushed).toHaveBeenCalledTimes(1);

    const undone = vi.fn();
    const id = showToast({
      mark: 'setting',
      text: 'Frame deleted',
      undo: () => undefined,
      redo: () => undefined,
      settle: undone,
    });
    undoToast(id);
    vi.advanceTimersByTime(TOAST_TTL_MS);
    expect(undone).not.toHaveBeenCalled();
  });

  it('ignores an unknown id and takes a custom time', () => {
    dismissToast(9999);
    showToast({ text: 'Quick', ttl: 100 });
    vi.advanceTimersByTime(100);
    expect(toasts).toHaveLength(0);
  });

  it('shows the same toast once: a repeat updates it in place and starts its time again', () => {
    const first = vi.fn();
    const second = vi.fn();
    const id = showToast({ text: 'File missing', action: { label: 'Models', run: first } });
    vi.advanceTimersByTime(1500);
    expect(showToast({ text: 'File missing', action: { label: 'Models', run: second } })).toBe(id);
    expect(toasts).toHaveLength(1);
    // the time began again with the repeat: 1.5 s + 1.5 s would have closed the first
    vi.advanceTimersByTime(1500);
    expect(toasts).toHaveLength(1);
    runToastAction(id);
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([0, 1]);
    // another word or another button is another toast
    showToast({ text: 'File missing' });
    showToast({ text: 'No engine' });
    expect(toasts.map((toast) => toast.text)).toEqual(['File missing', 'No engine']);
  });
});

describe('a toast replaced in place', () => {
  it('stays held under the pointer, and starts its time when the pointer leaves', () => {
    const id = showToast({ text: 'Undone A', slot: 'act' });
    holdToast(id);
    expect(showToast({ text: 'Undone B', slot: 'act' })).toBe(id);
    vi.advanceTimersByTime(60_000);
    expect(toasts.map((toast) => toast.text)).toEqual(['Undone B']);
    releaseToast(id);
    vi.advanceTimersByTime(TOAST_TTL_MS);
    expect(toasts).toHaveLength(0);

    const once = showToast({ text: 'Same' });
    holdToast(once);
    showToast({ text: 'Same' });
    vi.advanceTimersByTime(60_000);
    expect(toasts).toHaveLength(1);
  });

  it('lets the replaced toast settle, as one pushed out does', () => {
    const settle = vi.fn();
    showToast({ text: 'First', slot: 'act', settle });
    showToast({ text: 'Second', slot: 'act' });
    expect(settle).toHaveBeenCalledTimes(1);
    showToast({ text: 'Third', slot: 'act' });
    expect(settle).toHaveBeenCalledTimes(1);
    const again = vi.fn();
    showToast({ text: 'One', settle: again });
    showToast({ text: 'One' });
    expect(again).toHaveBeenCalledTimes(1);
  });
});

describe('toasts and the action history', () => {
  it('records a toast with an undo as a row, labelled with its text; plain and action toasts record nothing', () => {
    showToast({ text: 'Plain' });
    showToast({ text: 'With a button', action: { label: 'Show', run: () => undefined } });
    expect(useActStore().rows).toHaveLength(0);
    showToast({
      mark: 'setting',
      text: 'Frame in trash',
      undo: () => undefined,
      redo: () => undefined,
    });
    expect(useActStore().rows.map((row) => [row.label, row.state])).toEqual([
      ['Frame in trash', 'done'],
    ]);
  });

  it('says a refused flip in the words it gave, one toast, and leaves its row as it was', async () => {
    showToast({
      mark: 'setting',
      text: 'Frame moved',
      undo: () => Promise.reject(new ActRefused('Frame busy')),
      redo: () => undefined,
    });
    expect((await flipLatestAct('undo')).kind).toBe('failed');
    expect(toasts.map((toast) => toast.text)).toEqual(['Frame busy']);
    expect(useActStore().rows.at(-1)?.state).toBe('done');
  });

  it('closes a still-open toast without settling it when its row is flipped from the list or a key', async () => {
    const settle = vi.fn();
    const undo = vi.fn();
    showToast({ mark: 'setting', text: 'Frame deleted', undo, redo: () => undefined, settle });
    await flipLatestAct('undo');
    expect(undo).toHaveBeenCalledTimes(1);
    expect(toasts.map((toast) => toast.text)).toEqual([]);
    vi.advanceTimersByTime(10_000);
    expect(settle).not.toHaveBeenCalled();
    expect(useActStore().rows[0]?.state).toBe('undone');
  });

  it('makes the row dead when its toast settles: the deferred act is final', () => {
    showToast({
      mark: 'setting',
      text: 'Frame deleted',
      undo: () => undefined,
      redo: () => undefined,
      settle: () => undefined,
    });
    vi.advanceTimersByTime(TOAST_TTL_MS);
    expect(useActStore().rows[0]).toMatchObject({
      state: 'dead',
      reason: w().web.shared.lib.actHistory.dead.settled,
    });
  });

  it('leaves a row without a settle alive after its toast goes', () => {
    showToast({
      mark: 'setting',
      text: 'Frame in trash',
      undo: () => undefined,
      redo: () => undefined,
    });
    vi.advanceTimersByTime(TOAST_TTL_MS);
    expect(useActStore().rows[0]?.state).toBe('done');
  });

  it('gives a second toast of showToast its own row, and the toast to the newer one', () => {
    const first = vi.fn();
    const second = vi.fn();
    const id = showToast({
      mark: 'setting',
      text: 'Order changed',
      undo: first,
      redo: () => undefined,
    });
    showToast({ mark: 'setting', text: 'Order changed', undo: second, redo: () => undefined });
    expect(useActStore().rows).toHaveLength(2);
    expect(toasts).toHaveLength(1);
    undoToast(id);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('undoes the act of an older toast alone and takes its row out; the newer toast keeps its own', async () => {
    const older = vi.fn();
    const newer = vi.fn();
    const first = showToast({
      mark: 'setting',
      text: 'Older',
      undo: older,
      redo: () => undefined,
    });
    const second = showToast({
      mark: 'setting',
      text: 'Newer',
      undo: newer,
      redo: () => undefined,
    });
    undoToast(first);
    await until(() => {
      expect(useActStore().rows.map((row) => [row.label, row.state])).toEqual([['Newer', 'done']]);
    });
    expect([older.mock.calls.length, newer.mock.calls.length]).toEqual([1, 0]);
    undoToast(second);
    await until(() => {
      expect(useActStore().rows.map((row) => row.state)).toEqual(['undone']);
    });
  });

  it('says one toast when a walk of the list fails midway, and nothing when it went', async () => {
    const act = useActStore();
    act.record({ mark: 'setting', label: 'First', undo: () => undefined, redo: () => undefined });
    act.record({
      mark: 'setting',
      label: 'Second',
      undo: () => Promise.reject(new Error('offline')),
      redo: () => undefined,
    });
    act.record({ mark: 'setting', label: 'Third', undo: () => undefined, redo: () => undefined });
    expect((await goToAct(null)).kind).toBe('failed');
    expect(toasts.map((toast) => toast.text)).toEqual([
      w().web.shared.ui.toast.cannotUndo('Second'),
    ]);
    expect(act.rows.map((row) => row.state)).toEqual(['done', 'done', 'undone']);
    clearToasts();
    expect((await goToAct(act.rows[2]?.id ?? '')).kind).toBe('done');
    expect(toasts).toHaveLength(0);
  });

  it('names the row by its own label when the toast says something else (a model note may quote the prompt)', () => {
    showToast({
      mark: 'setting',
      text: 'model note',
      label: 'Prompt from the assistant',
      undo: () => undefined,
      redo: () => undefined,
    });
    expect(useActStore().rows.at(-1)?.label).toBe('Prompt from the assistant');
  });
});

describe('one path for every toast', () => {
  it('shows an identical toast once, in place, and counts how many times it came', () => {
    const first = showToast({ text: 'Already image 4' });
    vi.advanceTimersByTime(1000);
    const again = showToast({ text: 'Already image 4' });
    showToast({ text: 'Already image 4' });
    expect(again).toBe(first);
    expect(toasts.map((toast) => [toast.text, toast.count])).toEqual([['Already image 4', 3]]);
    // its time started again with the last one
    vi.advanceTimersByTime(1999);
    expect(toasts).toHaveLength(1);
  });

  it('does not let a duplicate eat the limit of three', () => {
    for (const text of ['a', 'a', 'a', 'a', 'b', 'c']) {
      showToast({ text });
    }
    expect(toasts.map((toast) => toast.text)).toEqual(['a', 'b', 'c']);
  });

  it('never settles a pending act early: an identical toast with a settle and no undo stands beside it', () => {
    const settled: string[] = [];
    showToast({ text: 'Removed', settle: () => settled.push('a') });
    showToast({ text: 'Removed', settle: () => settled.push('b') });
    expect(settled).toEqual([]);
    expect(toasts).toHaveLength(2);
  });

  it('writes no notification for a toast, and a failed row only for a toast marked as a failed call', () => {
    showToast({ text: 'Saved' });
    showToast({ mark: 'setting', text: 'Deleted', undo: () => undefined, redo: () => undefined });
    showToast({ text: 'Show', action: { label: 'Show', run: () => undefined } });
    const store = useNotificationStore();
    expect(store.rows).toEqual([]);
    showToast({ text: 'Not saved', failed: true });
    vi.advanceTimersByTime(TOAST_TTL_MS);
    expect(toasts).toHaveLength(0);
    expect(store.rows.map((row) => [row.text, row.tone])).toEqual([['Not saved', 'failed']]);
  });

  it('says one thing while the backend does not answer: a failed toast, not an answer', () => {
    useConnectionStore().state = 'reconnecting';
    showToast({ text: 'Not saved', failed: true });
    showToast({ text: 'Not renamed', failed: true });
    showToast({ text: 'PC only' });
    expect(toasts.map((t) => t.text)).toEqual([w().common.backendLost, 'PC only']);
    expect(useNotificationStore().rows.map((row) => row.text)).toEqual([w().common.backendLost]);
  });
});

describe('toasts across a change of side', () => {
  it('takes the toasts of the side left off the screen, and lets a deferred act settle on its own clock', () => {
    const settled: string[] = [];
    showToast({ text: 'plain' });
    showToast({
      mark: 'setting',
      text: 'deferred',
      undo: () => undefined,
      redo: () => undefined,
      settle: () => void settled.push('deferred'),
    });
    expect(toasts).toHaveLength(2);

    showSide('session');
    expect(toasts).toHaveLength(0);
    expect(settled).toEqual([]);
    vi.advanceTimersByTime(TOAST_TTL_MS);
    expect(settled).toEqual(['deferred']);
  });
});
