import { GROUP_STEPS } from '../../lib/index.ts';

import type { MaskOp } from './mask-ops.ts';

/** How many steps undo can walk back; older ones are folded into the base picture. The journal keeps the same number of rows for a visit. */
export const HISTORY_LIMIT = GROUP_STEPS;

/**
 * The steps that made the painted area, oldest first, and the ones undone (for redo). A new step drops what was undone. Past
 * `limit` steps the oldest is handed back by `push` so the owner folds it into the base picture: it stays painted but can no longer
 * be undone, so the list (and the replay) stays bounded whatever the session does.
 */
export class MaskHistory {
  private done: MaskOp[] = [];
  private undone: MaskOp[] = [];

  private readonly limit: number;

  constructor(limit: number = HISTORY_LIMIT) {
    this.limit = limit;
  }

  /** The steps in force, oldest first. */
  get ops(): readonly MaskOp[] {
    return this.done;
  }

  /** There is a step to take back. */
  get canUndo(): boolean {
    return this.done.length > 0;
  }

  /** There is a step to bring back. */
  get canRedo(): boolean {
    return this.undone.length > 0;
  }

  /** Adds a step; answers the oldest one if the bound pushed it out (to be folded into the base), else `undefined`. */
  push(op: MaskOp): MaskOp | undefined {
    this.undone = [];
    this.done.push(op);
    return this.done.length > this.limit ? this.done.shift() : undefined;
  }

  /** How many steps are in force. */
  get length(): number {
    return this.done.length;
  }

  /** Goes to `count` steps in force (kept within 0..all the steps there are) as undo and redo do, adding none; false when already there. */
  seek(count: number): boolean {
    const target = Math.min(Math.max(Math.trunc(count), 0), this.done.length + this.undone.length);
    const before = this.done.length;
    while (this.done.length > target && this.undo()) {
      // each pass takes one step back
    }
    while (this.done.length < target && this.redo()) {
      // each pass brings one step back
    }
    return this.done.length !== before;
  }

  /** Takes the last step back; false when there is none. */
  undo(): boolean {
    const op = this.done.pop();
    if (op === undefined) {
      return false;
    }
    this.undone.push(op);
    return true;
  }

  /** Brings the last undone step back; false when there is none. */
  redo(): boolean {
    const op = this.undone.pop();
    if (op === undefined) {
      return false;
    }
    this.done.push(op);
    return true;
  }
}
