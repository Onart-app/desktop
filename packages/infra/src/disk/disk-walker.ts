import { folderKey } from '@onart/core';

import { newTally, nodeWalkFs, walkFolder } from './folder-walk.ts';

import type { WalkFs } from './folder-walk.ts';
import type { DiskWalker } from '@onart/core';

/**
 * How long past its time bound a walk is waited for: a folder that does not answer at all (a share that went away) never reaches
 * the check between two files, so the walk is given up on after this and its call left to end by itself.
 */
const HUNG_WALK_GRACE_MS = 5_000;

/** A timer a walk is raced against: it fires `late` once and `cancel` ends it. */
export interface Backstop {
  readonly late: Promise<void>;
  cancel(): void;
}

/** The real timer; it never keeps the process alive. */
const timerBackstop = (ms: number): Backstop => {
  let handle: NodeJS.Timeout | undefined;
  const late = new Promise<void>((resolve) => {
    handle = setTimeout(resolve, ms);
    handle.unref();
  });
  return {
    late,
    cancel: () => {
      clearTimeout(handle);
    },
  };
};

/** What a test replaces: the clock the time bound reads, the file calls and the timer that gives up on a folder that never answers. */
export interface DiskWalkerOptions {
  readonly now?: (() => number) | undefined;
  readonly fs?: WalkFs | undefined;
  readonly backstop?: ((ms: number) => Backstop) | undefined;
}

/**
 * core's `DiskWalker` over node:fs: the bytes and the number of the plain files under a folder (but the folders it is told to skip),
 * read-only, no link followed. The walk stops at its time bound and answers what it had counted, marked not complete; one that never
 * answers is given up on a few seconds later with the same answer. A folder that is not there or cannot be read has no figure
 * (`undefined`); an abort rejects.
 */
export const makeDiskWalker = ({
  now = Date.now,
  fs = nodeWalkFs,
  backstop = timerBackstop,
}: DiskWalkerOptions = {}): DiskWalker => ({
  walk: async (folder, { signal, budgetMs, skip = [] }) => {
    const tally = newTally();
    const guard = backstop(budgetMs + HUNG_WALK_GRACE_MS);
    const rules = {
      fs,
      signal,
      until: { at: now() + budgetMs, now },
      skip: new Set(skip.map(folderKey)),
    };
    const walking = walkFolder(folder, tally, rules).then(() => 'ended' as const);
    try {
      const outcome = await Promise.race([walking, guard.late.then(() => 'late' as const)]);
      if (outcome === 'late') {
        tally.complete = false;
      }
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }
      return undefined; // missing or refused: the folder has no figure
    } finally {
      guard.cancel();
      tally.closed = true;
      void walking.catch(() => undefined); // a walk given up on may still fail later: nobody waits for it
    }
    return { bytes: tally.bytes, files: tally.files, complete: tally.complete };
  },
});
