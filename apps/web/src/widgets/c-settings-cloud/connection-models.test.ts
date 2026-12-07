import { describe, expect, it } from 'vitest';

import { connectionModelsView, togglePicked } from './connection-models.ts';

const listed = Array.from({ length: 42 }, (_, index) => `model-${String(index + 1)}`);

describe('the models of a connection’s page', () => {
  it('shows eight of 42 listed models with the search above and «Ще 34» behind them, and all of them once expanded', () => {
    const closed = connectionModelsView(listed, [], '', false);
    const open = connectionModelsView(listed, [], '', true);

    expect(closed.search).toBe(true);
    expect(closed.rows).toHaveLength(8);
    expect(closed.hidden).toBe(34);
    expect(open.rows).toHaveLength(42);
    expect(open.hidden).toBe(0);
  });

  it('keeps a picked name the list lacks as a row, so a hand-typed model can be taken back, and stands no search for a short list', () => {
    const view = connectionModelsView(['a', 'b'], ['b', 'typed-by-hand'], '', false);

    expect(view.rows).toEqual([
      { name: 'a', picked: false },
      { name: 'b', picked: true },
      { name: 'typed-by-hand', picked: true },
    ]);
    expect(view.search).toBe(false);
  });

  it('filters by every typed word and picks or drops a name', () => {
    const found = connectionModelsView(listed, [], 'model-4', true);

    expect(found.rows.map((row) => row.name)).toEqual([
      'model-4',
      'model-40',
      'model-41',
      'model-42',
    ]);
    expect(togglePicked(['a'], 'b')).toEqual(['a', 'b']);
    expect(togglePicked(['a', 'b'], 'a')).toEqual(['b']);
  });
});
