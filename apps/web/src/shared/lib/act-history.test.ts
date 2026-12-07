import { HISTORY_DEPTH } from '@onart/contracts';
import { describe, expect, it, vi } from 'vitest';

import {
  actStateOf,
  ActEnded,
  cutTail,
  deadReasonOf,
  DEAD_REASONS,
  keepLive,
  killFramesRows,
  newAct,
  newestDone,
  nextRedo,
  pushAct,
  runFlip,
  serialQueue,
  walkStep,
} from './act-history.ts';

import type { ActEntry } from './act-history.ts';

const noop = (): void => undefined;
const row = (id: string, extra: Partial<ActEntry> = {}): ActEntry => ({
  ...newAct({ mark: 'setting', label: id, undo: noop, redo: noop }, id, 0),
  ...extra,
});

describe('frames deleted for good', () => {
  it('kill the rows about them and no other', () => {
    const rows = [row('a', { frames: ['f1'] }), row('b', { frames: ['f2'] }), row('c')];
    const after = killFramesRows(rows, ['f1']);
    expect(after.map((one) => one.state)).toEqual(['dead', 'done', 'done']);
    expect(after.map((one) => deadReasonOf(one, 0))).toEqual([DEAD_REASONS.gone, null, null]);
  });
});

describe('keepLive', () => {
  it('keeps the live label and hold on the flip result', () => {
    const next = row('a', { state: 'undone', label: 'old' });
    expect(keepLive(next, row('a', { label: 'new', expires: 9 }))).toMatchObject({
      state: 'undone',
      label: 'new',
      expires: 9,
    });
    expect(keepLive(next, undefined)).toBe(next);
  });

  it('keeps a row dead that went dead while its flip ran', () => {
    const dead = row('a', { state: 'dead', reason: DEAD_REASONS.gone });
    expect(keepLive(row('a', { state: 'done' }), dead)).toBe(dead);
  });
});

describe('which row a key takes', () => {
  it('takes the newest done row for undo and the oldest undone row for redo, a dead row standing anywhere', () => {
    const rows = [
      row('a'),
      row('d'),
      row('e', { state: 'dead' }),
      row('b', { state: 'undone' }),
      row('c', { state: 'undone' }),
    ];
    expect(newestDone(rows, 0)?.id).toBe('d');
    expect(nextRedo(rows)?.id).toBe('b');
    expect(newestDone([row('x', { state: 'undone' })], 0)).toBeUndefined();
    expect(nextRedo([row('x')])).toBeUndefined();
  });

  it('skips a done row whose hold ended: it is dead, with the reason of its tooltip', () => {
    const held = row('b', { expires: 1000 });
    const rows = [row('a'), held];
    expect(newestDone(rows, 999)?.id).toBe('b');
    expect(newestDone(rows, 1000)?.id).toBe('a');
    expect(actStateOf(held, 1000)).toBe('dead');
    expect(deadReasonOf(held, 1000)).toBe(DEAD_REASONS.expired);
    expect(deadReasonOf(row('a'), 1000)).toBeNull();
  });
});

describe('the grey tail', () => {
  it('is cut from the oldest undone row on, a dead row after it going too and a dead row before it staying', () => {
    const rows = [
      row('a'),
      row('x', { state: 'dead' }),
      row('b'),
      row('c', { state: 'undone' }),
      row('y', { state: 'dead' }),
      row('d', { state: 'undone' }),
    ];
    expect(cutTail(rows).map((one) => one.id)).toEqual(['a', 'x', 'b']);
    expect(cutTail(rows.slice(0, 3)).map((one) => one.id)).toEqual(['a', 'x', 'b']);
    expect(cutTail([])).toEqual([]);
  });
});

describe('the depth', () => {
  it('keeps the newest rows up to the depth and lets the older ones go silently', () => {
    let rows: ActEntry[] = [];
    for (let i = 0; i < HISTORY_DEPTH.default + 5; i += 1) {
      rows = pushAct(rows, row(`r${String(i)}`), HISTORY_DEPTH.default);
    }
    expect(rows).toHaveLength(HISTORY_DEPTH.default);
    expect(rows[0]?.id).toBe('r5');
    expect(rows.at(-1)?.id).toBe(`r${String(HISTORY_DEPTH.default + 4)}`);
    expect(pushAct(rows, row('z'), HISTORY_DEPTH.min)).toHaveLength(HISTORY_DEPTH.min);
  });

  it('cuts the grey tail before it pushes: a new act wipes the undone rows', () => {
    const rows = [row('a'), row('b', { state: 'undone' }), row('c', { state: 'undone' })];
    expect(pushAct(rows, row('n'), 20).map((one) => one.id)).toEqual(['a', 'n']);
  });
});

describe('a walk', () => {
  const rows = [
    row('a'),
    row('b'),
    row('x', { state: 'dead' }),
    row('c'),
    row('d', { state: 'undone' }),
    row('e', { state: 'undone' }),
  ];
  const step = (at: number, list = rows): [string, string] | undefined => {
    const next = walkStep(list, at, 0);
    return next === undefined ? undefined : [next.entry.id, next.direction];
  };

  it('undoes the newest done row above the target, stepping over a dead row', () => {
    expect(step(0)).toEqual(['c', 'undo']);
    expect(step(1)).toEqual(['c', 'undo']);
    expect(step(-1)).toEqual(['c', 'undo']);
    expect(step(3)).toBeUndefined();
  });

  it('redoes the oldest undone row at or below the target when nothing done is left above it', () => {
    expect(step(4)).toEqual(['d', 'redo']);
    expect(step(5)).toEqual(['d', 'redo']);
    expect(
      step(
        5,
        rows.map((one) => (one.id === 'd' ? { ...one, state: 'done' as const } : one)),
      ),
    ).toEqual(['e', 'redo']);
  });

  it('counts a done row whose hold ended as dead', () => {
    const held = [row('a'), row('b', { expires: 10 })];
    expect(walkStep(held, -1, 5)?.entry.id).toBe('b');
    expect(walkStep(held, -1, 10)?.entry.id).toBe('a');
  });
});

/** The row a flip ended with. */
function after(outcome: Awaited<ReturnType<typeof runFlip>>): ActEntry {
  if (outcome.kind === 'none' || outcome.kind === 'failed') {
    throw new Error(`the flip ended as ${outcome.kind}`);
  }
  return outcome.entry;
}

describe('runFlip', () => {
  it('undoes a done row into undone and redoes it back', async () => {
    const undo = vi.fn();
    const redo = vi.fn();
    const undone = after(await runFlip(row('a', { undo, redo }), 'undo', 0));
    expect(undone.state).toBe('undone');
    const redone = after(await runFlip(undone, 'redo', 0));
    expect(redone.state).toBe('done');
    expect([undo.mock.calls.length, redo.mock.calls.length]).toEqual([1, 1]);
  });

  it('does nothing for a row in the wrong state', async () => {
    const undo = vi.fn();
    expect(await runFlip(row('a', { state: 'undone', undo }), 'undo', 0)).toEqual({
      kind: 'none',
    });
    expect(await runFlip(row('a', { state: 'dead', undo }), 'undo', 0)).toEqual({
      kind: 'none',
    });
    expect(undo).not.toHaveBeenCalled();
  });

  it('kills a row whose hold ended without running anything', async () => {
    const undo = vi.fn();
    const outcome = await runFlip(row('a', { undo, expires: 10 }), 'undo', 10);
    expect(outcome).toMatchObject({
      kind: 'dead',
      reason: DEAD_REASONS.expired,
      entry: { state: 'dead' },
    });
    expect(undo).not.toHaveBeenCalled();
  });

  it('kills a row for NOT_FOUND or an ended hold, but not for a passing failure', async () => {
    const failing = (error: Error): ActEntry => row('a', { undo: () => Promise.reject(error) });
    const gone = Object.assign(new Error('x'), { code: 'NOT_FOUND' });
    expect(await runFlip(failing(gone), 'undo', 0)).toMatchObject({
      kind: 'dead',
      reason: DEAD_REASONS.gone,
    });
    // a restore of a frame deleted for good answers INVALID_INPUT with details.status 'purged'
    const purged = Object.assign(new Error('x'), {
      code: 'INVALID_INPUT',
      data: { id: 'frm_1', status: 'purged' },
    });
    expect(await runFlip(failing(purged), 'undo', 0)).toMatchObject({
      kind: 'dead',
      reason: DEAD_REASONS.gone,
    });
    expect(await runFlip(failing(new ActEnded('Slot taken')), 'undo', 0)).toMatchObject({
      kind: 'dead',
      reason: 'Slot taken',
    });
    for (const passing of [
      new Error('offline'),
      Object.assign(new Error('x'), { code: 'CONFLICT' }),
    ]) {
      expect(await runFlip(failing(passing), 'undo', 0)).toMatchObject({
        kind: 'failed',
        entry: { state: 'done' },
      });
    }
  });
});

describe('serialQueue', () => {
  it('runs a task at once when idle and the next one only after the running one ends, in order', async () => {
    const queue = serialQueue();
    const order: string[] = [];
    let release: () => void = noop;
    const first = queue.run(
      () =>
        new Promise<void>((resolve) => {
          order.push('first start');
          release = () => {
            order.push('first end');
            resolve();
          };
        }),
    );
    expect(order).toEqual(['first start']);
    const second = queue.run(() => {
      order.push('second');
      return Promise.resolve();
    });
    await Promise.resolve();
    expect(order).toEqual(['first start']);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['first start', 'first end', 'second']);
  });

  it('goes on after a task failed', async () => {
    const queue = serialQueue();
    await expect(queue.run(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await expect(queue.run(() => Promise.resolve(3))).resolves.toBe(3);
  });
});

describe('what gives an act its icon', () => {
  it('is a mark or the frames the act is about: an input with neither is refused by the type check', () => {
    // @ts-expect-error neither a mark nor frames: the row would wear no icon (add a mark to ActMark and its icon to MARK_ICONS)
    const bare = newAct({ label: 'x', undo: noop, redo: noop }, 'a', 0);
    const framed = newAct({ frames: ['frm_a'], label: 'x', undo: noop, redo: noop }, 'b', 0);
    expect(bare.mark).toBeUndefined();
    expect(framed.frames).toEqual(['frm_a']);
  });
});
