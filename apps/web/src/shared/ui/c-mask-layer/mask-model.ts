import { MaskHistory } from './mask-history.ts';
import { byKind, isStroke, joinBoxes, kindOf, MASK_KINDS, strokeBox } from './mask-ops.ts';

import type { Point, Size } from '../c-image-stage/zoom.ts';
import type { MaskKind, MaskOp, MaskTool, PixelBox, Stroke } from './mask-ops.ts';
import type { MaskSurface, MaskSurfaces } from './mask-surface.ts';

/** The box area, in px, above which an outline is traced at a coarser step. */
const COARSE_TRACE_PIXELS = 1024 * 1024;

/** What a committed step was: a brush stroke, a straight line, an eraser stroke or line, a clear, or a drop that changed an area's kind. */
export type MaskStepKind = 'stroke' | 'line' | 'erase' | 'clear' | 'retag';

/** A step the history took: what it was, how many steps are in force now, and whether the bound folded the oldest one into the base. */
export interface MaskStep {
  readonly kind: MaskStepKind;
  readonly steps: number;
  readonly folded: boolean;
}

/**
 * Who hears the model: `changed` every change, also a stroke growing; `settled` only a change that leaves the painted area in a new state;
 * `stepped` only a new step (not an undo, a redo or a seek), for an owner that keeps a journal of them.
 */
export interface MaskListener {
  readonly changed: () => void;
  readonly settled?: () => void;
  readonly stepped?: (step: MaskStep) => void;
}

/** A stroke being drawn: the tip is fixed when the press begins, the points grow. */
interface Live {
  readonly tool: MaskTool;
  readonly size: number;
  readonly points: Point[];
  /** It began as a straight line from the last point (a Shift press). */
  readonly line: boolean;
  /** The kind of area the brush paints. */
  readonly kind: MaskKind;
}

/** What kind of step `op` is; `line` says a stroke began as a straight line. */
function stepKind(op: MaskOp, line: boolean): MaskStepKind {
  if (!isStroke(op)) {
    return op.tool;
  }
  if (op.tool === 'eraser') {
    return 'erase';
  }
  return line ? 'line' : 'stroke';
}

/** Draws one step on a surface. */
function apply(surface: MaskSurface, op: MaskOp): void {
  if (isStroke(op)) {
    surface.stroke(op);
  } else if (op.tool === 'retag') {
    surface.retag(op.at, op.to);
  } else {
    surface.clear();
  }
}

/**
 * The painted area of one frame: a list of strokes and clears (`MaskHistory`) replayed onto a surface of the frame's size, with undo
 * and redo over that list — no bitmap per step. The steps older than the bound, and a mask brought back from a draft, live in a
 * second, hidden surface (the base) that is drawn first. The listener's `changed` hears every change, also a stroke growing; `settled` only a
 * change that leaves the painted area in a new state (a step recorded, undone, redone, sought, a clear, a load), which is when its outline
 * is traced. Whether anything is
 * painted is read only where it can be (`reach`, the brush strokes' boxes since the last clear) and only when a step can change it.
 */
export class MaskModel {
  private readonly history = new MaskHistory();
  private readonly surface: MaskSurface;
  private base: MaskSurface | undefined;
  private live: Live | undefined;
  /** Nothing is painted on the surface (a live stroke aside). */
  private unpainted = true;
  /** The kind of area the next brush stroke paints (the owner sets it; the edit kind until it does). */
  paints: MaskKind = 'edit';
  /** Which kinds hold paint on the surface (a live stroke aside). */
  private present: Readonly<Record<MaskKind, boolean>> = byKind(() => false);
  /** Where the surface may hold paint: the base's reach and the brush strokes in force since the last clear. */
  private reach: PixelBox | undefined;
  /** Where the base may hold paint. */
  private baseReach: PixelBox | undefined;

  private readonly surfaces: MaskSurfaces;
  private readonly frame: Size;
  private readonly listener: MaskListener;

  constructor(
    surfaces: MaskSurfaces,
    frame: Size,
    screen: HTMLCanvasElement | undefined,
    listener: MaskListener,
  ) {
    this.surfaces = surfaces;
    this.frame = frame;
    this.listener = listener;
    this.surface = surfaces.create(frame, screen);
  }

  /** Nothing is painted (a brush stroke being drawn counts as soon as it begins). */
  get empty(): boolean {
    return this.unpainted && this.live?.tool !== 'brush';
  }

  /** Which kinds of area are painted (a brush stroke being drawn counts as soon as it begins). */
  get painted(): Readonly<Record<MaskKind, boolean>> {
    const live = this.live?.tool === 'brush' ? this.live.kind : undefined;
    return byKind((kind) => this.present[kind] || live === kind);
  }

  /** How many connected areas each kind holds (read off the surface, so ask when the painting is done). */
  areas(): Readonly<Record<MaskKind, number>> {
    return this.surface.areas();
  }

  /** There is a step to take back. */
  get canUndo(): boolean {
    return this.history.canUndo;
  }

  /** There is a step to bring back. */
  get canRedo(): boolean {
    return this.history.canRedo;
  }

  /** A stroke is being drawn. */
  get drawing(): boolean {
    return this.live !== undefined;
  }

  /** How many steps are in force (what `seek` counts in). */
  get steps(): number {
    return this.history.length;
  }

  /** The last point of the newest step in force when that is a stroke (its end for a drag, the dot for a tap); none after a clear or with no step. */
  get lastPoint(): Point | undefined {
    const newest = this.history.ops.at(-1);
    return newest !== undefined && isStroke(newest) ? newest.points.at(-1) : undefined;
  }

  /**
   * Starts a stroke at `at` (frame px); a press that ends without moving leaves a dot. With `from` it starts as a straight line from
   * there to `at`, and goes on from `at` as a drag does.
   */
  begin(tool: MaskTool, size: number, at: Point, from?: Point): void {
    this.cancel();
    const joined = from !== undefined && (from.x !== at.x || from.y !== at.y);
    const points = joined ? [from, at] : [at];
    const kind = this.paints;
    this.live = { tool, size, points, line: joined, kind };
    this.surface.stroke({ tool, size, points, kind });
    this.listener.changed();
  }

  /** Carries the live stroke to `at`; a point where the pointer already is adds nothing. */
  extend(at: Point): void {
    const { live } = this;
    const last = live?.points.at(-1);
    if (live === undefined || last === undefined || (last.x === at.x && last.y === at.y)) {
      return;
    }
    live.points.push(at);
    this.surface.stroke({ tool: live.tool, size: live.size, points: [last, at], kind: live.kind });
    this.listener.changed();
  }

  /** Draws a whole stroke at once and makes it a step (a mask built in code: the showcase, a restored session). */
  paint(stroke: Stroke): void {
    if (this.live === undefined) {
      this.surface.stroke(stroke);
      this.record(stroke);
    }
  }

  /** The press was released: the stroke becomes a step of the history. */
  finish(): void {
    const { live } = this;
    if (live !== undefined) {
      this.live = undefined;
      this.record(
        { tool: live.tool, size: live.size, points: live.points, kind: live.kind },
        live.line,
      );
    }
  }

  /** The press was called off (Esc, a pinch, the mode ending): what it drew is gone. */
  cancel(): void {
    if (this.live !== undefined) {
      this.live = undefined;
      this.replay(false);
    }
  }

  /** «Скасувати» (not while a stroke is being drawn). */
  undo(): void {
    if (this.live === undefined && this.history.undo()) {
      this.replay();
    }
  }

  /** «Повернути» (not while a stroke is being drawn). */
  redo(): void {
    if (this.live === undefined && this.history.redo()) {
      this.replay();
    }
  }

  /** Goes to `count` steps in force as undo and redo do (more steps than there are is all of them), adding none (not while a stroke is being drawn). */
  seek(count: number): void {
    if (this.live === undefined && this.history.seek(count)) {
      this.replay();
    }
  }

  /**
   * A drop of the other kind's icon: the connected area under `at` becomes `to`, a step like a stroke (undo turns it back), its pixels
   * untouched. False, and no step, where no area of the other kind lies under `at` (not while a stroke is being drawn).
   */
  retag(at: Point, to: MaskKind): boolean {
    const from = this.live === undefined ? this.surface.kindAt(at) : undefined;
    if (from === undefined || from === to) {
      return false;
    }
    this.surface.retag(at, to);
    this.record({ tool: 'retag', at, to });
    return true;
  }

  /** «Очистити»: a step like a stroke, so undo brings the mask back; clearing nothing is no step. */
  clear(): void {
    if (this.live === undefined && !this.unpainted) {
      this.record({ tool: 'clear' });
    }
  }

  /** Takes a stored mask as the first layer, under every step (call it before the first stroke). */
  async load(src: string): Promise<void> {
    const base = this.base ?? this.surfaces.create(this.frame);
    if (await base.load(src)) {
      this.base = base;
      this.baseReach = { x: 0, y: 0, ...this.frame };
      this.replay();
      // a stored mask read over the network can land under a stroke in progress: the replay wiped what the stroke drew so far
      if (this.live !== undefined) {
        this.surface.stroke(this.live);
      }
    }
  }

  /** The export for the engine (see `MaskSurface.png`). */
  png(): Promise<Blob | undefined> {
    return this.surface.png();
  }

  /** The outline of the painted area of `kind` (both kinds without one) as SVG path data in frame px, sampling every `step`-th pixel (see `MaskSurface.trace`); read only where paint may lie. */
  trace(step: number, kind?: MaskKind): string {
    const { reach } = this;
    if (this.unpainted || reach === undefined || (kind !== undefined && !this.present[kind])) {
      return '';
    }
    // a box past `COARSE_TRACE_PIXELS` is sampled every second pixel at least: a full 2048 px frame at every pixel overruns the budget
    const coarse = reach.width * reach.height > COARSE_TRACE_PIXELS ? 2 : 1;
    return this.surface.trace(reach, Math.max(step, coarse), kind);
  }

  /** Draws the painted area on the screen canvas at the picture's zoom `scale`. */
  render(scale: number): void {
    this.surface.render(scale);
  }

  /** Puts a finished step on the history; the step the bound pushed out is folded into the base. */
  private record(op: MaskOp, line = false): void {
    const folded = this.history.push(op);
    if (folded !== undefined) {
      this.base ??= this.surfaces.create(this.frame);
      apply(this.base, folded);
      this.baseReach = this.grow(this.baseReach, folded);
    }
    if (op.tool === 'clear') {
      this.surface.clear();
    }
    this.reach = this.grow(this.reach, op);
    this.unpainted = this.unpaintedAfter(op);
    this.present = this.kindsAfter(op);
    this.listener.changed();
    this.listener.settled?.();
    this.listener.stepped?.({
      kind: stepKind(op, line),
      steps: this.history.length,
      folded: folded !== undefined,
    });
  }

  /**
   * Whether nothing is painted after `op`, reading the surface only where and when the step can tell: a brush on paint keeps it,
   * an eraser on nothing keeps nothing, a clear leaves nothing.
   */
  private unpaintedAfter(op: MaskOp): boolean {
    if (op.tool === 'clear') {
      return true;
    }
    if (op.tool === 'retag') {
      return this.unpainted;
    }
    if (op.tool === 'brush') {
      // the mask was empty, so only this stroke can have painted
      return this.unpainted && this.emptyIn(strokeBox(op, this.frame));
    }
    return this.unpainted || this.emptyIn(this.reach);
  }

  /**
   * Which kinds hold paint after `op` (`unpainted` already says it): the kind a brush stroke paints does; the others are read only where
   * `op` could have taken their paint away, and only if they held some.
   */
  private kindsAfter(op: MaskOp): Readonly<Record<MaskKind, boolean>> {
    const brushed = isStroke(op) && op.tool === 'brush' ? kindOf(op) : undefined;
    // an eraser leaves the one kind that held paint holding it while something is still painted: no read tells more
    const sole =
      op.tool === 'eraser' && MASK_KINDS.filter((kind) => this.present[kind]).length === 1;
    const holds = (kind: MaskKind): boolean => {
      if (this.unpainted) {
        return false;
      }
      if (kind === brushed || (sole && this.present[kind])) {
        return true;
      }
      return (op.tool === 'retag' || this.present[kind]) && !this.emptyIn(this.reach, kind);
    };
    return byKind(holds);
  }

  /** Where paint may lie after `op` on a surface whose paint lay within `box`. */
  private grow(box: PixelBox | undefined, op: MaskOp): PixelBox | undefined {
    if (op.tool === 'clear') {
      return undefined;
    }
    return op.tool === 'brush' ? joinBoxes(box, strokeBox(op, this.frame)) : box;
  }

  /** Nothing of `kind` (of either without one) is painted inside `box` (none: nowhere to look). */
  private emptyIn(box: PixelBox | undefined, kind?: MaskKind): boolean {
    return box === undefined || this.surface.isEmpty(box, kind);
  }

  /** Redraws the surface from the base and the steps in force; `settle: false` where the painted area is what it was (a stroke called off). */
  private replay(settle = true): void {
    this.surface.clear();
    if (this.base !== undefined) {
      this.surface.paint(this.base);
    }
    this.reach = this.baseReach;
    this.history.ops.forEach((op) => {
      apply(this.surface, op);
      this.reach = this.grow(this.reach, op);
    });
    this.present = byKind((kind) => !this.emptyIn(this.reach, kind));
    this.unpainted = !MASK_KINDS.some((kind) => this.present[kind]);
    this.listener.changed();
    if (settle) {
      this.listener.settled?.();
    }
  }
}
