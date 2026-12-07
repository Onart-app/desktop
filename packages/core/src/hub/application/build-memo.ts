/**
 * A few built results of a hub list, each kept while the data it was built from stays the same. A page call must not build ~1,400
 * rows again (about 1,100 cache reads): the first call builds the arranged-to-be rows, the next pages of the same list read them back.
 * An entry is valid while `bump()` was not called since it was built AND the `stamp` the caller passes (what the caller can see cheaply:
 * the list's fetch time, the GPU, the installed files) is the same. The wiring calls `bump()` when a download or an install changed what
 * a row says, and `bump(repos)` when the background fill read those repos only: the next call then builds the rows of those repos
 * again and keeps the rest. Two calls that meet while a build runs share it; a failed build is forgotten; the oldest entry goes
 * once more than `max` keys are held.
 */
export interface BuildMemo<T> {
  /**
   * The result for `key` built under `stamp` since the last `bump()`, else the result of `build()` (kept for the next call). With
   * `patch`, repos named by `bump(repos)` since the result was built are handed to it with the result kept, and its answer is the
   * result; without it such a bump builds the whole result again.
   */
  get: (
    key: string,
    stamp: string,
    build: () => Promise<T>,
    patch?: (kept: T, repos: ReadonlySet<string>) => Promise<T>,
  ) => Promise<T>;
  /** Marks everything built so far as out of date, or, with `repos`, only what those repos' rows say. */
  bump: (repos?: readonly string[]) => void;
}

/** One kept result: what it was built under, the promise of it and the repos changed since. */
interface Entry<T> {
  readonly at: string;
  result: Promise<T>;
  readonly changed: Set<string>;
}

/** A memo of at most `max` keys (four by default: the catalog and a few wide searches). */
export function makeBuildMemo<T>(max = 4): BuildMemo<T> {
  let version = 0;
  const entries = new Map<string, Entry<T>>();

  /** Forgets `entry`'s result when it fails, unless a newer one took its place. */
  const forgetOnFailure = (key: string, entry: Entry<T>, result: Promise<T>): void => {
    result.catch(() => {
      if (entries.get(key) === entry && entry.result === result) {
        entries.delete(key);
      }
    });
  };

  return {
    get: (key, stamp, build, patch) => {
      const at = `${String(version)}|${stamp}`;
      const kept = entries.get(key);
      if (kept?.at === at && (kept.changed.size === 0 || patch !== undefined)) {
        if (kept.changed.size > 0 && patch !== undefined) {
          const repos = new Set(kept.changed);
          kept.changed.clear();
          kept.result = kept.result.then((result) => patch(result, repos));
          forgetOnFailure(key, kept, kept.result);
        }
        return kept.result;
      }
      const entry: Entry<T> = { at, result: build(), changed: new Set() };
      entries.delete(key);
      entries.set(key, entry);
      for (const oldest of [...entries.keys()].slice(0, Math.max(0, entries.size - max))) {
        entries.delete(oldest);
      }
      forgetOnFailure(key, entry, entry.result);
      return entry.result;
    },
    bump: (repos) => {
      if (repos === undefined) {
        version += 1;
        return;
      }
      for (const entry of entries.values()) {
        repos.forEach((repo) => entry.changed.add(repo));
      }
    },
  };
}
