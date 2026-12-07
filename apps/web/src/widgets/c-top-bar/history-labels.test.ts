import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { dayClockText } from '../../shared/lib/index.ts';
import { auditHandler } from '../../testing/shortcut-audit.ts';
import { fakeId } from '../../testing/fake-ids.ts';
import { historyRowKey } from './history-keys.ts';
import { historyView } from './history-labels.ts';

import type { ActEntry } from '../../shared/lib/index.ts';
import type { HistoryRowView } from './history-labels.ts';

const noop = (): void => undefined;
const AT = new Date(2026, 10, 3, 14, 2).getTime();
const row = (id: string, extra: Partial<ActEntry> = {}): ActEntry => ({
  id,
  label: `act ${id}`,
  at: AT,
  state: 'done',
  undo: noop,
  redo: noop,
  ...extra,
});
const undone = { state: 'undone' } as const;

/** The view of `rows` (oldest first) by key. */
function viewOf(rows: readonly ActEntry[], now = AT): Record<string, HistoryRowView> {
  return Object.fromEntries(historyView(rows, now).rows.map((one) => [one.key, one]));
}

describe('historyView', () => {
  it('says empty for no acts', () => {
    expect(historyView([], AT)).toEqual({ empty: true, grey: false, rows: [], initial: null });
  });

  it('says there is a grey tail only while a row is rolled back, a dead row not counting', () => {
    expect(historyView([row('a'), row('b')], AT).grey).toBe(false);
    expect(historyView([row('a'), row('b', undone)], AT).grey).toBe(true);
    expect(historyView([row('a', { state: 'dead' })], AT).grey).toBe(false);
  });

  it('lists the rows newest first with the time of the act, and no base row', () => {
    const view = historyView([row('a'), row('b')], AT);
    expect(view.empty).toBe(false);
    expect(view.rows.map((one) => [one.key, one.text, one.time])).toEqual([
      ['b', 'act b', '14:02'],
      ['a', 'act a', '14:02'],
    ]);
  });

  it('gives a row in effect the roll-back button that includes it: the target is the nearest row in effect below, Ctrl+Z on the newest', () => {
    const view = viewOf([row('a'), row('b'), row('c')]);
    expect(view.c?.button).toEqual({
      target: 'b',
      icon: 'revert',
      label: w().web.widgets.cTopBar.history.rollBack,
      kbd: 'Ctrl+Z',
    });
    expect(view.b?.button).toMatchObject({ target: 'a', icon: 'revert', kbd: undefined });
    expect([view.a?.undone, view.b?.undone, view.c?.undone]).toEqual([false, false, false]);
  });

  it('gives the oldest row in effect the roll-back button to the state before every act (a null target)', () => {
    expect(viewOf([row('a'), row('b')]).a?.button?.target).toBeNull();
    expect(viewOf([row('a')]).a?.button).toMatchObject({ target: null, kbd: 'Ctrl+Z' });
    // a grey row below does not count as a state in effect
    expect(viewOf([row('a', undone), row('b')]).b?.button?.target).toBeNull();
  });

  it('gives a grey row the bring-back button to itself, dims its words, and says «Повернути все» on the newest row', () => {
    const view = viewOf([row('a'), row('b', undone), row('c', undone)]);
    expect(view.b).toMatchObject({
      undone: true,
      button: {
        target: 'b',
        icon: 'redo',
        label: w().web.widgets.cTopBar.history.bringBack,
        kbd: 'Ctrl+Shift+Z',
      },
    });
    expect(view.c).toMatchObject({
      undone: true,
      button: {
        target: 'c',
        icon: 'redo',
        label: w().web.widgets.cTopBar.history.bringAll,
        kbd: undefined,
      },
    });
  });

  it('gives a dead row no button, its reason and a dim look, also one whose hold ended', () => {
    const dead = w().web.shared.lib.actHistory.dead;
    const view = viewOf(
      [row('a', { state: 'dead', reason: dead.settled }), row('b', { expires: AT + 10 })],
      AT + 10,
    );
    expect([view.a, view.b].map((one) => [one?.dead, one?.button, one?.reason])).toEqual([
      [true, null, dead.settled],
      [true, null, dead.expired],
    ]);
  });

  it('walks a roll-back past a dead row: the target is the nearest row in effect below, and the dead row has none', () => {
    const view = viewOf([
      row('a'),
      row('x', { state: 'dead' }),
      row('b'),
      row('y', { state: 'dead' }),
      row('c'),
    ]);
    expect(view.c?.button?.target).toBe('b');
    expect(view.b?.button?.target).toBe('a');
    expect(view.x?.button).toBeNull();
    expect(view.y?.button).toBeNull();
    expect(view.c?.boundary).toBe(true);
    expect(view.b?.button?.kbd).toBeUndefined();
    expect(view.c?.button?.kbd).toBe('Ctrl+Z');
  });

  it('shows Ctrl+Z on the newest row in effect and Ctrl+Shift+Z on the next grey row to bring back, no other', () => {
    const view = viewOf([row('a'), row('b'), row('c', undone), row('d', undone)]);
    expect(Object.values(view).map((one) => [one.key, one.button?.kbd])).toEqual([
      ['d', undefined],
      ['c', 'Ctrl+Shift+Z'],
      ['b', 'Ctrl+Z'],
      ['a', undefined],
    ]);
  });

  it('opens the focus on the boundary, and with nothing in effect on the oldest grey row', () => {
    expect(historyView([row('a'), row('b'), row('c', undone)], AT).initial).toBe('b');
    expect(historyView([row('a', undone), row('b', undone), row('c', undone)], AT).initial).toBe(
      'a',
    );
    expect(historyView([row('a', { state: 'dead' })], AT).initial).toBeNull();
    expect(historyView([], AT).initial).toBeNull();
  });

  it("tells in the left box's tooltip the label, a dead row's reason, what the act was about, then the day with the clock", () => {
    const superseded = w().web.shared.lib.actHistory.dead.superseded;
    const view = viewOf([
      row('a', { detail: 'Harbour' }),
      row('d', { state: 'dead', reason: superseded, detail: 'X' }),
      row('p'),
    ]);
    expect(view.a?.tip).toEqual([['act a'], ['Harbour'], [dayClockText(AT)]]);
    expect(view.d?.tip).toEqual([['act d'], [superseded], ['X'], [dayClockText(AT)]]);
    expect(view.p?.tip).toEqual([['act p'], [dayClockText(AT)]]);
    // a tap on a touch screen says the detail and the date only, joined by a comma, with no label
    expect(view.a?.tipText).toBe(`Harbour, ${dayClockText(AT)}`);
    expect(view.d?.tipText).toBe(`X, ${dayClockText(AT)}`);
    expect(view.p?.tipText).toBe(dayClockText(AT));
  });
});

describe('the history list against the shortcuts list', () => {
  it("hangs the thumbnail of the act's first frame, and none on an act with no frame", () => {
    const view = viewOf([row('a', { frames: [fakeId('frm', 1), fakeId('frm', 2)] }), row('b')]);

    expect(view.a?.thumb).toBe(fakeId('frm', 1));
    expect(view.b?.thumb).toBeNull();
  });

  it('reads Enter on a row, and nothing else', () => {
    auditHandler('act-row', (event) => historyRowKey(event), { Enter: 'flip' });
  });
});
