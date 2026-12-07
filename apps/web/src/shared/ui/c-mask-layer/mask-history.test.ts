import { describe, expect, it } from 'vitest';

import { HISTORY_LIMIT, MaskHistory } from './mask-history.ts';

import type { MaskOp } from './mask-ops.ts';

const dot = (x: number): MaskOp => ({ tool: 'brush', size: 8, points: [{ x, y: 0 }] });
const xs = (history: MaskHistory): (number | 'clear')[] =>
  history.ops.map((op) =>
    op.tool === 'brush' || op.tool === 'eraser' ? (op.points[0]?.x ?? -1) : 'clear',
  );

describe('MaskHistory', () => {
  it('walks back and forward over the steps', () => {
    const history = new MaskHistory();
    [1, 2, 3].forEach((x) => history.push(dot(x)));
    expect(history.undo()).toBe(true);
    expect(xs(history)).toEqual([1, 2]);
    expect(history.canRedo).toBe(true);
    expect(history.redo()).toBe(true);
    expect(xs(history)).toEqual([1, 2, 3]);
    expect(history.canRedo).toBe(false);
  });

  it('has nothing to undo or redo when empty', () => {
    const history = new MaskHistory();
    expect(history.canUndo).toBe(false);
    expect(history.undo()).toBe(false);
    expect(history.redo()).toBe(false);
  });

  it('drops the undone steps when a new one is made', () => {
    const history = new MaskHistory();
    [1, 2].forEach((x) => history.push(dot(x)));
    history.undo();
    history.push(dot(3));
    expect(xs(history)).toEqual([1, 3]);
    expect(history.canRedo).toBe(false);
  });

  it('keeps a clear as a step that undo takes back', () => {
    const history = new MaskHistory();
    history.push(dot(1));
    history.push({ tool: 'clear' });
    expect(xs(history)).toEqual([1, 'clear']);
    history.undo();
    expect(xs(history)).toEqual([1]);
  });

  it('holds 100 steps and hands the oldest back as the 101st comes', () => {
    const history = new MaskHistory();
    const folded: (MaskOp | undefined)[] = [];
    for (let x = 0; x <= HISTORY_LIMIT; x += 1) {
      folded.push(history.push(dot(x)));
    }
    expect(HISTORY_LIMIT).toBe(100);
    expect(history.ops).toHaveLength(100);
    expect(folded.filter((one) => one !== undefined)).toEqual([dot(0)]);
    expect(xs(history)[0]).toBe(1);
    let undone = 0;
    while (history.undo()) {
      undone += 1;
    }
    expect(undone).toBe(100);
  });
});
