import { w } from '../i18n/index.ts';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';

import { GROUP_STEPS } from './act-history.ts';
import { useActStore } from './act-store.ts';

beforeEach(() => {
  setActivePinia(createPinia());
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

/** A store whose group `g` holds `n` quiet rows named `g1`…`gn`, after the rows `before` (each flip writes into `calls`). */
function visit(n: number, before: readonly string[] = []) {
  const made = journal(before);
  const group = 'visit';
  const steps = Array.from({ length: n }, (_, at) =>
    made.act.record({
      mark: 'setting',
      label: w().common.areaActWords.stroke,
      detail: `step ${String(at + 1)}`,
      group,
      quiet: true,
      undo: () => void made.calls.push(`undo step ${String(at + 1)}`),
      redo: () => void made.calls.push(`redo step ${String(at + 1)}`),
    }),
  );
  return { ...made, group, steps };
}

describe('a group', () => {
  it('counts as one row against the depth, however many steps it holds', () => {
    useActStore().setDepth(20);
    const { act } = visit(30, ['a', 'b']);
    const more = (count: number): void => {
      for (let i = 0; i < count; i += 1) {
        act.record({ mark: 'setting', label: `n${String(i)}`, undo: noop, redo: noop });
      }
    };
    expect(act.rows).toHaveLength(32);
    // 'a', 'b' and the group are 3 units; 17 more acts make 20, the depth
    more(17);
    expect(act.rows).toHaveLength(49);
    // the 21st unit takes the oldest one, then the next
    more(1);
    expect(act.rows[0]?.label).toBe('b');
    more(1);
    expect(act.rows[0]?.group).toBe('visit');
    expect(act.rows).toHaveLength(30 + 19);
    // and the group goes whole, when it is the oldest unit
    more(1);
    expect(act.rows.some((row) => row.group === 'visit')).toBe(false);
    expect(act.rows).toHaveLength(20);
  });

  it('holds at most the kit’s bound of steps: the oldest step of a longer group leaves', () => {
    const { act } = visit(GROUP_STEPS + 5);
    expect(act.rows).toHaveLength(GROUP_STEPS);
    expect(act.rows[0]?.detail).toBe('step 6');
    expect(act.rows.at(-1)?.detail).toBe(`step ${String(GROUP_STEPS + 5)}`);
  });
});

describe('the fold', () => {
  it('replaces the group by one row where the group stood, the grey steps gone', async () => {
    const { act, group } = visit(3, ['a']);
    await act.flipLatest('undo');
    const id = act.fold(group, {
      mark: 'setting',
      label: w().common.areaActWords.painted,
      undo: noop,
      redo: noop,
    });
    expect(id).not.toBeNull();
    expect(states(act)).toEqual(['a:done', `${w().common.areaActWords.painted}:done`]);
    expect(act.rows[1]?.group).toBeUndefined();
    expect(act.rows[1]?.id).toBe(id);
  });

  it('leaves no row when nothing in the group is in force, and drops its grey rows', async () => {
    const { act, group } = visit(2, ['a']);
    await act.flipLatest('undo');
    await act.flipLatest('undo');
    expect(act.fold(group, { mark: 'setting', label: 'x', undo: noop, redo: noop })).toBeNull();
    expect(states(act)).toEqual(['a:done']);
  });

  it('only removes the group when no row is given, so the caller records its own', () => {
    const { act, group } = visit(2, ['a']);
    expect(act.fold(group)).toBeNull();
    expect(states(act)).toEqual(['a:done']);
    act.record({ mark: 'setting', label: 'hand-off', undo: noop, redo: noop });
    expect(states(act)).toEqual(['a:done', 'hand-off:done']);
  });
});

describe('the fence', () => {
  it('stops the keys’ undo at the group’s first row: the first step goes, the act before it does not', async () => {
    const { act, calls, group } = visit(2, ['a']);
    act.setFence(group);
    expect(act.canUndo).toBe(true);
    await act.flipLatest('undo');
    expect(await act.flipLatest('undo')).toMatchObject({ kind: 'done' });
    expect(act.canUndo).toBe(false);
    expect(await act.flipLatest('undo')).toEqual({ kind: 'none' });
    expect(calls).toEqual(['undo step 2', 'undo step 1']);
    const stroke = w().common.areaActWords.stroke;
    expect(states(act)).toEqual(['a:done', `${stroke}:undone`, `${stroke}:undone`]);
    // redo is not fenced
    expect(await act.flipLatest('redo')).toMatchObject({ kind: 'done' });
  });

  it('does not stop the list: a walk goes past the fence', async () => {
    const { act, group, calls } = visit(1, ['a']);
    act.setFence(group);
    await act.goTo(null);
    expect(calls).toEqual(['undo step 1', 'undo a']);
    expect(states(act)).toEqual(['a:undone', `${w().common.areaActWords.stroke}:undone`]);
  });

  it('lifts with null, and the keys go on through the older acts', async () => {
    const { act, group, calls } = visit(1, ['a']);
    act.setFence(group);
    act.setFence(null);
    await act.flipLatest('undo');
    await act.flipLatest('undo');
    expect(calls).toEqual(['undo step 1', 'undo a']);
  });
});

describe('«Застосувати»', () => {
  it('drops the grey rows at once, keeps the rows in effect and counts a change', async () => {
    const { act } = journal(['a', 'b', 'c']);
    await act.flipLatest('undo');
    await act.flipLatest('undo');
    const pulse = act.pulse;
    act.apply();
    expect(states(act)).toEqual(['a:done']);
    expect(act.pulse).toBe(pulse + 1);
    expect(await act.flipLatest('redo')).toEqual({ kind: 'none' });
  });

  it('ends a walk under way, as a new act does', async () => {
    const { act } = journal(['a', 'b', 'c']);
    await act.flipLatest('undo');
    const walk = act.goTo(null);
    act.apply();
    await walk;
    // the walk undid b, whose row left as a new act's flip leaves it, and then ended
    expect(states(act)).toEqual(['a:done']);
  });
});
