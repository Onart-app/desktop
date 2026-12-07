import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { folderKey } from '@onart/core';

import type { Dirent } from 'node:fs';

/** The two file calls a walk makes; a test passes its own (a folder that never answers). */
export interface WalkFs {
  readonly readdir: (folder: string) => Promise<Dirent[]>;
  readonly size: (file: string) => Promise<number>;
}

/** What a walk has counted so far; the walk adds to it as it goes, so a cut walk still holds what it found. */
export interface Tally {
  bytes: number;
  files: number;
  /** `false` once the walk was cut at its time bound. */
  complete: boolean;
  /** Set by whoever stopped waiting for the walk: it adds nothing after. */
  closed: boolean;
}

/** An empty tally. */
export const newTally = (): Tally => ({ bytes: 0, files: 0, complete: true, closed: false });

/** The time bound of a walk: the moment it stops, read from `now`. */
export interface Until {
  readonly at: number;
  readonly now: () => number;
}

/** What a walk is held to. */
export interface WalkRules {
  readonly fs: WalkFs;
  readonly signal: AbortSignal;
  /** Stops the walk at this moment, leaving what it counted; absent: it walks to the end. */
  readonly until?: Until | undefined;
  /** Folders (as core's `folderKey` spells them) the walk does not enter: another place counts them. */
  readonly skip?: ReadonlySet<string> | undefined;
}

/** The files whose sizes are read at once: a flat folder of ten thousand files does not open ten thousand at a time. */
const SIZES_AT_ONCE = 128;

/** The real calls: a listing with the kinds of entry, and a file's own size (a link is not followed). */
export const nodeWalkFs: WalkFs = {
  readdir: (folder) => readdir(folder, { withFileTypes: true }),
  size: (file) =>
    lstat(file).then(
      (info) => info.size,
      () => 0, // a file that vanishes under the walk (a download finishing) counts for nothing
    ),
};

/** Whether the time bound has passed; the tally then says the walk is cut. */
const cutAtBound = (tally: Tally, until: Until | undefined): boolean => {
  const passed = until !== undefined && until.now() >= until.at;
  if (passed) {
    tally.complete = false;
  }
  return passed;
};

/** Adds the sizes of `files` to the tally, a slice at a time, until the time bound. */
const addFiles = async (
  files: readonly string[],
  tally: Tally,
  { fs, signal, until }: WalkRules,
): Promise<void> => {
  for (let at = 0; at < files.length; at += SIZES_AT_ONCE) {
    signal.throwIfAborted();
    if (cutAtBound(tally, until)) {
      return;
    }
    const slice = files.slice(at, at + SIZES_AT_ONCE);
    const sizes = await Promise.all(slice.map((file) => fs.size(file)));
    if (tally.closed) {
      return;
    }
    tally.bytes += sizes.reduce((total, size) => total + size, 0);
    tally.files += slice.length;
  }
};

/**
 * Adds the sizes of the plain files under `folder` to `tally`, every folder below it walked but those of `rules.skip`; a link counts
 * for nothing and is not followed, a folder below that cannot be read counts for nothing, and `folder` itself that cannot be read
 * rejects. Past the time bound it stops with `tally.complete` false and what it had counted. Rejects when the signal aborts. Read-only.
 */
export const walkFolder = async (folder: string, tally: Tally, rules: WalkRules): Promise<void> => {
  const pending = [folder];
  const going = (): boolean => tally.complete && !tally.closed;
  for (let at = pending.pop(); at !== undefined && going(); at = pending.pop()) {
    rules.signal.throwIfAborted();
    if (cutAtBound(tally, rules.until)) {
      return;
    }
    const entries = await rules.fs.readdir(at).catch((error: unknown) => {
      if (at === folder) {
        throw error;
      }
      return []; // a folder below that was removed or refused under the walk
    });
    pending.push(
      ...entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(at, entry.name))
        .filter((path) => rules.skip?.has(folderKey(path)) !== true),
    );
    const files = entries.filter((entry) => entry.isFile()).map((entry) => join(at, entry.name));
    await addFiles(files, tally, rules);
  }
};
