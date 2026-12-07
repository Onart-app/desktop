import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { until } from '../../../testing/until.ts';
import { w } from '../../i18n/index.ts';
import { useActStore } from '../../lib/index.ts';
import { pressAct } from './act-press.ts';
import { clearToasts, runToastAction, showToast, toasts } from './toasts.ts';

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
});
afterEach(() => {
  clearToasts();
  vi.useRealTimers();
});

const noop = (): void => undefined;

describe('the key press', () => {
  it('moves the boundary one row and answers with a toast whose button steps back', async () => {
    const act = useActStore();
    act.record({ mark: 'setting', label: 'Renamed', undo: noop, redo: noop });
    await pressAct('undo');
    expect(toasts.map((toast) => toast.text)).toEqual([w().web.shared.ui.toast.undone('Renamed')]);
    expect(act.rows[0]?.state).toBe('undone');
    runToastAction(toasts[0]?.id ?? 0);
    await until(() => {
      expect(act.rows[0]?.state).toBe('done');
    });
  });

  it('says there is nothing to do on an empty journal', async () => {
    await pressAct('undo');
    await pressAct('redo');
    expect(toasts.map((toast) => toast.text)).toEqual([w().web.shared.ui.toast.nothingToRedo]);
  });

  it('closes the toast when the boundary has moved on since, so its button is never left to meet a newer row', async () => {
    const act = useActStore();
    act.record({ mark: 'setting', label: 'A', undo: noop, redo: noop });
    act.record({ mark: 'setting', label: 'B', undo: noop, redo: noop });
    await pressAct('undo');
    expect(toasts).toHaveLength(1);
    // the user presses a row of the list: the boundary goes down to the base
    await act.goTo(null);
    expect(act.rows.map((row) => row.state)).toEqual(['undone', 'undone']);
    await until(() => {
      expect(toasts).toHaveLength(0);
    });
  });

  it('closes the toast when a new act cuts the grey tail its button would bring back', async () => {
    const act = useActStore();
    act.record({ mark: 'setting', label: 'A', undo: noop, redo: noop });
    await pressAct('undo');
    expect(toasts).toHaveLength(1);
    act.record({ mark: 'setting', label: 'B', undo: noop, redo: noop });
    await until(() => {
      expect(toasts).toHaveLength(0);
    });
  });
});

describe('the key press on an act with words of its own', () => {
  it('says what the undo did, not that the act was cancelled', async () => {
    showToast({
      mark: 'setting',
      text: 'In trash',
      undone: 'Brought back',
      undo: noop,
      redo: noop,
    });
    await pressAct('undo');
    expect(toasts.map((toast) => toast.text)).toEqual(['Brought back']);
  });
});

describe('the key press on a quiet row', () => {
  it('flips it and says nothing, the journal still counting the change', async () => {
    const act = useActStore();
    act.record({ mark: 'setting', label: 'Мазок', quiet: true, undo: noop, redo: noop });
    const pulse = act.pulse;
    await pressAct('undo');
    expect(toasts).toHaveLength(0);
    expect(act.rows[0]?.state).toBe('undone');
    expect(act.pulse).toBe(pulse + 1);
    await pressAct('redo');
    expect(toasts).toHaveLength(0);
    expect(act.rows[0]?.state).toBe('done');
  });

  it('answers "nothing to undo" at the fence, not a row before it', async () => {
    const act = useActStore();
    act.record({ mark: 'setting', label: 'Старе', undo: noop, redo: noop });
    act.record({
      mark: 'setting',
      label: 'Мазок',
      group: 'g',
      quiet: true,
      undo: noop,
      redo: noop,
    });
    act.setFence('g');
    await pressAct('undo');
    await pressAct('undo');
    expect(toasts.map((toast) => toast.text)).toEqual([w().web.shared.ui.toast.nothingToUndo]);
    expect(act.rows.map((row) => row.state)).toEqual(['done', 'undone']);
  });
});
