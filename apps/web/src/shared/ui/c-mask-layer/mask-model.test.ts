import { describe, expect, it, vi } from 'vitest';

import { fakeSurfaces, strokeToken } from './fake-surface.ts';
import { HISTORY_LIMIT } from './mask-history.ts';
import { MaskModel } from './mask-model.ts';

import type { MaskStep } from './mask-model.ts';

import type { Stroke } from './mask-ops.ts';

const FRAME = { width: 400, height: 300 };

/** A model on fakes; `screen` is the surface the layer shows. */
function make() {
  const seam = fakeSurfaces();
  const changed = vi.fn();
  const model = new MaskModel(seam, FRAME, undefined, { changed });
  const [screen] = seam.made;
  if (screen === undefined) {
    throw new Error('the model made no screen surface');
  }
  return { model, screen, seam, changed };
}

const dab = (x: number, tool: Stroke['tool'] = 'brush'): Stroke => ({
  tool,
  size: 16,
  points: [{ x, y: 5 }],
});

/** Draws a stroke through the pointer's path: begin, two moves, release. */
function drag(model: MaskModel, x: number, tool: Stroke['tool'] = 'brush'): void {
  model.begin(tool, 16, { x, y: 5 });
  model.extend({ x: x + 1, y: 5 });
  model.extend({ x: x + 2, y: 5 });
  model.finish();
}

describe('MaskModel', () => {
  it('draws a stroke as the pointer moves and keeps it as one step', () => {
    const { model, screen } = make();
    expect(model.empty).toBe(true);
    model.begin('brush', 16, { x: 10, y: 5 });
    expect(model.empty).toBe(false);
    model.extend({ x: 20, y: 5 });
    model.extend({ x: 20, y: 5 });
    expect(screen.calls).toEqual(['stroke:brush:16:1', 'stroke:brush:16:2']);
    model.finish();
    expect(model.canUndo).toBe(true);
    model.undo();
    expect(screen.painted).toEqual([]);
    expect(model.empty).toBe(true);
  });

  it('makes a press without a move a dot', () => {
    const { model, screen } = make();
    model.begin('brush', 16, { x: 10, y: 5 });
    model.finish();
    expect(screen.painted).toEqual([strokeToken(dab(10))]);
  });

  it('undoes and redoes by replaying the list', () => {
    const { model, screen } = make();
    [10, 50, 90].forEach((x) => {
      drag(model, x);
    });
    model.undo();
    expect(screen.painted).toHaveLength(2);
    model.undo();
    model.redo();
    expect(screen.painted).toHaveLength(2);
    model.redo();
    expect(screen.painted).toHaveLength(3);
    expect(model.canRedo).toBe(false);
  });

  it('clears as a step: undo brings the mask back, a new stroke after an undo drops redo', () => {
    const { model, screen } = make();
    drag(model, 10);
    drag(model, 50);
    model.clear();
    expect(model.empty).toBe(true);
    expect(screen.painted).toEqual([]);
    model.undo();
    expect(screen.painted).toHaveLength(2);
    model.undo();
    drag(model, 90);
    expect(model.canRedo).toBe(false);
  });

  it('clears nothing when nothing is painted', () => {
    const { model } = make();
    model.clear();
    expect(model.canUndo).toBe(false);
  });

  it('lets Esc call a stroke off: what it drew is gone and no step is made', () => {
    const { model, screen } = make();
    drag(model, 10);
    model.begin('brush', 16, { x: 70, y: 5 });
    model.extend({ x: 80, y: 5 });
    model.cancel();
    expect(model.drawing).toBe(false);
    expect(screen.painted).toHaveLength(1);
    model.undo();
    expect(model.canUndo).toBe(false);
  });

  it('leaves undo, redo and clear alone while a stroke is being drawn', () => {
    const { model } = make();
    drag(model, 10);
    model.begin('brush', 16, { x: 70, y: 5 });
    model.undo();
    model.clear();
    expect(model.drawing).toBe(true);
    model.finish();
    expect(model.canUndo).toBe(true);
  });

  it('erases with the eraser as a step of its own', () => {
    const { model, screen } = make();
    drag(model, 10);
    drag(model, 50, 'eraser');
    expect(screen.painted).toEqual([]);
    model.undo();
    expect(screen.painted).toHaveLength(1);
  });

  it('keeps 100 steps and folds the older ones into the base, which stays painted', () => {
    const { model, screen, seam } = make();
    for (let x = 0; x < HISTORY_LIMIT + 5; x += 1) {
      model.paint(dab(x));
    }
    let undone = 0;
    while (model.canUndo) {
      model.undo();
      undone += 1;
    }
    expect(undone).toBe(HISTORY_LIMIT);
    // the five oldest are no longer a step but are still on the surface
    expect(screen.painted).toHaveLength(5);
    expect(seam.made).toHaveLength(2);
    expect(model.empty).toBe(false);
    model.redo();
    expect(screen.painted).toHaveLength(6);
  });

  it('takes a stored mask as the first layer: under the strokes, cleared by «Очистити», back with undo', async () => {
    const { model, screen } = make();
    await model.load('/draft/mask.png');
    expect(model.empty).toBe(false);
    expect(model.canUndo).toBe(false);
    drag(model, 10);
    expect(screen.painted[0]).toBe('draft:/draft/mask.png');
    model.clear();
    expect(model.empty).toBe(true);
    model.undo();
    expect(screen.painted).toHaveLength(2);
  });

  it('keeps a stroke in progress when the stored mask lands under it', async () => {
    const { model, screen } = make();
    model.begin('brush', 16, { x: 10, y: 5 });
    await model.load('/draft/mask.png');
    expect(screen.painted).toHaveLength(2);
    expect(screen.painted[0]).toBe('draft:/draft/mask.png');
  });

  it('reads whether anything is painted only where a step may have painted, and only when the step can change it', () => {
    const { model, screen } = make();
    // wholly outside the frame: nothing is painted and nothing is read
    model.paint({ tool: 'brush', size: 16, points: [{ x: -50, y: -50 }] });
    expect(model.empty).toBe(true);
    model.paint({
      tool: 'brush',
      size: 16,
      points: [
        { x: 10, y: 5 },
        { x: 30, y: 5 },
      ],
    });
    // a brush on a painted mask reads nothing
    model.paint(dab(200));
    expect(screen.reads).toEqual(['1,0,38,14']);
    // an eraser reads the strokes' box since the last clear; a clear reads nothing
    model.paint(dab(10, 'eraser'));
    model.clear();
    expect(screen.reads).toEqual(['1,0,38,14', '1,0,208,14']);
    expect(model.empty).toBe(true);
  });

  it('exports what the screen surface holds', async () => {
    const { model, screen } = make();
    drag(model, 10);
    const blob = await model.png();
    expect(blob?.type).toBe('image/png');
    expect(screen.calls).toContain('png');
  });

  it('starts a stroke as a straight line from a point and goes on freehand from its end', () => {
    const { model, screen } = make();
    model.begin('brush', 16, { x: 100, y: 5 }, { x: 10, y: 5 });
    model.extend({ x: 120, y: 5 });
    model.finish();
    // the step in the list is one stroke: a replay draws it whole
    model.undo();
    model.redo();
    expect(screen.painted).toEqual([
      strokeToken({
        tool: 'brush',
        size: 16,
        points: [
          { x: 10, y: 5 },
          { x: 100, y: 5 },
          { x: 120, y: 5 },
        ],
      }),
    ]);
    expect(model.steps).toBe(1);
    expect(model.lastPoint).toEqual({ x: 120, y: 5 });
  });

  it('gives the last point of the newest stroke in force: a drag’s end, a tap’s dot, none after a clear, all undone or on a fresh mask', () => {
    const { model } = make();
    expect(model.lastPoint).toBeUndefined();
    drag(model, 10);
    expect(model.lastPoint).toEqual({ x: 12, y: 5 });
    model.begin('eraser', 16, { x: 50, y: 7 });
    model.finish();
    expect(model.lastPoint).toEqual({ x: 50, y: 7 });
    model.undo();
    expect(model.lastPoint).toEqual({ x: 12, y: 5 });
    model.clear();
    expect(model.lastPoint).toBeUndefined();
    model.undo();
    expect(model.lastPoint).toEqual({ x: 12, y: 5 });
    model.undo();
    expect(model.lastPoint).toBeUndefined();
  });

  it('seeks to a count of steps as undo and redo go, adding no step, and keeps within the steps there are', () => {
    const { model, screen, changed } = make();
    [10, 30, 50].forEach((x) => {
      model.paint(dab(x));
    });
    model.seek(1);
    expect(model.steps).toBe(1);
    expect(screen.painted).toEqual([strokeToken(dab(10))]);
    model.seek(3);
    expect(screen.painted).toHaveLength(3);
    model.seek(99);
    expect(model.steps).toBe(3);
    model.seek(-4);
    expect(model.steps).toBe(0);
    expect(model.empty).toBe(true);
    expect(model.canRedo).toBe(true);
    // nothing new to redo or undo changes nothing
    const calls = changed.mock.calls.length;
    model.seek(0);
    expect(changed.mock.calls.length).toBe(calls);
    // a new step drops what was undone, as after undo
    model.paint(dab(70));
    expect(model.canRedo).toBe(false);
    expect(model.steps).toBe(1);
  });

  it('keeps the steps bound: older ones fold into the base and cannot be sought back to', () => {
    const { model } = make();
    for (let one = 0; one < HISTORY_LIMIT + 5; one += 1) {
      model.paint(dab(one));
    }
    expect(model.steps).toBe(HISTORY_LIMIT);
    model.seek(0);
    expect(model.steps).toBe(0);
    model.seek(HISTORY_LIMIT + 5);
    expect(model.steps).toBe(HISTORY_LIMIT);
  });

  it('tells when the painted area settles: a step, an undo, a seek, a clear, not a stroke growing or called off', () => {
    const seam = fakeSurfaces();
    const settled = vi.fn();
    const model = new MaskModel(seam, FRAME, undefined, { changed: vi.fn(), settled });
    model.begin('brush', 16, { x: 10, y: 5 });
    model.extend({ x: 20, y: 5 });
    model.cancel();
    expect(settled).not.toHaveBeenCalled();
    drag(model, 10);
    expect(settled).toHaveBeenCalledTimes(1);
    model.undo();
    model.redo();
    model.seek(0);
    model.seek(1);
    model.clear();
    expect(settled).toHaveBeenCalledTimes(6);
  });

  it('traces the outline inside the box where paint may lie, and nothing when nothing is painted', () => {
    const { model, screen } = make();
    expect(model.trace(1)).toBe('');
    expect(screen.calls).not.toContain('trace:1@0,0,400,300');
    model.paint(dab(200));
    expect(model.trace(2)).not.toBe('');
    expect(screen.calls.at(-1)).toBe('trace:2@191,0,18,14');
    model.clear();
    expect(model.trace(1)).toBe('');
  });

  it('tells an owner of each new step: its kind, the steps in force, and when the bound folded the oldest into the base', () => {
    const seam = fakeSurfaces();
    const steps: MaskStep[] = [];
    const model = new MaskModel(seam, FRAME, undefined, {
      changed: vi.fn(),
      stepped: (step) => void steps.push(step),
    });
    drag(model, 10);
    model.begin('brush', 16, { x: 30, y: 5 }, { x: 10, y: 5 });
    model.finish();
    model.paint(dab(50, 'eraser'));
    model.clear();
    expect(steps.map((step) => [step.kind, step.steps, step.folded])).toEqual([
      ['stroke', 1, false],
      ['line', 2, false],
      ['erase', 3, false],
      ['clear', 4, false],
    ]);
    // an undo, a redo and a seek are not new steps
    model.undo();
    model.redo();
    model.seek(1);
    expect(steps).toHaveLength(4);
    model.seek(0);
    for (let at = 0; at < HISTORY_LIMIT; at += 1) {
      model.paint(dab(at));
    }
    expect(steps.at(-1)?.folded).toBe(false);
    model.paint(dab(0));
    expect(steps.at(-1)).toMatchObject({ steps: HISTORY_LIMIT, folded: true });
  });

  it('turns a detail area into an edit one by a drop, a step that undo takes back, its pixels kept', () => {
    const { model, screen } = make();
    model.paints = 'detail';
    drag(model, 100);
    expect(model.painted).toEqual({ remove: false, edit: false, detail: true });
    const before = [...screen.painted];
    expect(model.retag({ x: 100, y: 5 }, 'edit')).toBe(true);
    expect(model.painted).toEqual({ remove: false, edit: true, detail: false });
    // the same stroke stands, only the kind changed
    expect(screen.painted).toHaveLength(before.length);
    expect(screen.painted[0]?.replace('detail/', '')).toBe(before[0]?.replace('detail/', ''));
    model.undo();
    expect(model.painted).toEqual({ remove: false, edit: false, detail: true });
  });

  it('paints the remove kind apart from the others and moves an area to it by a drop', () => {
    const { model } = make();
    model.paints = 'remove';
    drag(model, 100);
    expect(model.painted).toEqual({ remove: true, edit: false, detail: false });
    expect(model.retag({ x: 100, y: 5 }, 'edit')).toBe(true);
    expect(model.painted).toEqual({ remove: false, edit: true, detail: false });
    expect(model.areas().remove).toBe(0);
  });

  it('records no step for a drop on nothing or on an area of that kind already', () => {
    const { model } = make();
    expect(model.retag({ x: 100, y: 5 }, 'detail')).toBe(false);
    drag(model, 100);
    const steps = model.steps;
    expect(model.retag({ x: 100, y: 5 }, 'edit')).toBe(false);
    expect(model.steps).toBe(steps);
  });
});
