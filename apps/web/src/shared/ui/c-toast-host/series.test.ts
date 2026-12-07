import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { until } from '../../../testing/until.ts';
import { useActStore } from '../../lib/index.ts';
import { clearToasts, showToast, toasts, TOAST_TTL_MS, undoToast } from './toasts.ts';

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
});
afterEach(() => {
  clearToasts();
  vi.useRealTimers();
});

describe('a series of one act', () => {
  const trash = (name: string, log: string[], total = 1) => ({
    mark: 'trash' as const,
    text: total === 1 ? 'Frame in trash' : `${String(total)} frames in trash`,
    undo: () => void log.push(`undo ${name}`),
    redo: () => undefined,
    tally: {
      kind: 'trash',
      count: total,
      say: (sum: number) => (sum === 1 ? 'Frame in trash' : `${String(sum)} frames in trash`),
    },
  });

  it('is one toast whose words carry the sum and whose undo restores every act', async () => {
    const log: string[] = [];
    const first = showToast(trash('a', log));
    const second = showToast(trash('b', log));
    expect(second).toBe(first);
    expect(toasts.map((toast) => [toast.text, toast.count])).toEqual([['2 frames in trash', 1]]);
    undoToast(first);
    await until(() => {
      expect(log).toHaveLength(2);
    });
    expect(log).toEqual(['undo b', 'undo a']);
    expect(toasts).toHaveLength(0);
  });

  it('counts «×N» where the act words no count', () => {
    const undo = (): void => undefined;
    showToast({ mark: 'setting', text: 'Removed', undo, redo: undo });
    showToast({ mark: 'setting', text: 'Removed', undo, redo: undo });
    expect(toasts.map((toast) => [toast.text, toast.count])).toEqual([['Removed', 2]]);
  });

  it('never undoes an act that stands between the acts of the series', async () => {
    const log: string[] = [];
    const id = showToast(trash('a', log));
    showToast({
      mark: 'setting',
      text: 'Other step',
      undo: () => void log.push('undo between'),
      redo: () => undefined,
    });
    showToast(trash('b', log));
    undoToast(id);
    await until(() => {
      expect(log).toHaveLength(2);
    });
    expect(log).toEqual(['undo b', 'undo a']);
    expect(
      useActStore()
        .rows.filter((row) => row.state === 'done')
        .map((row) => row.label),
    ).toEqual(['Other step']);
  });

  it('keeps an act that settles at the toast’s end: two discards never purge early and one undo restores both', async () => {
    const log: string[] = [];
    const discard = (name: string) => ({
      mark: 'trash' as const,
      text: 'Frame deleted',
      undo: () => void log.push(`show ${name}`),
      redo: () => undefined,
      settle: () => void log.push(`purge ${name}`),
    });
    showToast(discard('a'));
    vi.advanceTimersByTime(1500);
    const id = showToast(discard('b'));
    vi.advanceTimersByTime(1500);
    expect(log).toEqual([]);
    undoToast(id);
    await until(() => {
      expect(log).toHaveLength(2);
    });
    expect(log).toEqual(['show b', 'show a']);
    vi.advanceTimersByTime(60_000);
    expect(log).toEqual(['show b', 'show a']);
  });

  it('purges every act of the series when its toast ends, and marks every row final', () => {
    const log: string[] = [];
    const discard = (name: string) => ({
      mark: 'trash' as const,
      text: 'Frame deleted',
      undo: () => undefined,
      redo: () => undefined,
      settle: () => void log.push(`purge ${name}`),
    });
    showToast(discard('a'));
    showToast(discard('b'));
    vi.advanceTimersByTime(TOAST_TTL_MS);
    expect(log).toEqual(['purge a', 'purge b']);
    expect(useActStore().rows.map((row) => row.state)).toEqual(['dead', 'dead']);
  });

  it('does not merge an act that settles with one that does not', () => {
    const undo = (): void => undefined;
    showToast({ mark: 'setting', text: 'Removed', undo, redo: undo, settle: () => undefined });
    showToast({ mark: 'setting', text: 'Removed', undo, redo: undo });
    expect(toasts).toHaveLength(2);
  });

  it('lets one row flipped by the list leave the series while the others stay', async () => {
    const log: string[] = [];
    showToast(trash('a', log));
    showToast(trash('b', log));
    const rows = useActStore().rows;
    await useActStore().cancelFromToast(rows[0]?.id ?? '');
    expect(toasts.map((toast) => toast.text)).toEqual(['Frame in trash']);
    await useActStore().cancelFromToast(rows[1]?.id ?? '');
    expect(toasts).toHaveLength(0);
  });
});
