import type { FrameFiles, FrameRepository } from '../application/ports.ts';

/** The calls of the disk that change it. */
const FILE_WRITES: ReadonlySet<string> = new Set([
  'moveIn',
  'cropIn',
  'copyIn',
  'writeText',
  'writeBytes',
  'remove',
]);

/** The calls of the rows that change them. */
const ROW_WRITES: ReadonlySet<string> = new Set([
  'markMove',
  'update',
  'relocate',
  'leaveCard',
  'setMain',
  'insert',
  'drop',
]);

/** A studio that can die between two writes, over a disk and rows that outlive it. */
export interface Crash<F extends FrameFiles, R extends FrameRepository> {
  /** The disk as the dying studio sees it. */
  readonly files: F;
  /** The rows as the dying studio sees them. */
  readonly frames: R;
  /**
   * Another store of the rows (the references', the keep journal) on the same disk: the calls named in `writes` count and die
   * with the studio like the others; its reads only fail once it is dead.
   */
  watch<T extends object>(target: T, writes: readonly string[]): T;
  /** How many writes (a file's or a row's) have gone through. */
  writes(): number;
  /**
   * Dies once `writes` more have gone through: from then on every call throws, so nothing is undone and nothing else is written. With
   * `cut`, a `moveIn` that is the last write is cut between its link and its unlink: the file lies in both places.
   */
  dieAfter(writes: number, cut?: boolean): void;
  /** The next start: calls work again, over the same disk and rows. */
  restart(): void;
}

/** Counts the writes of `files` and `frames`, and kills the studio after the n-th (see {@link Crash}). */
export const makeCrash = <F extends FrameFiles, R extends FrameRepository>(
  files: F,
  frames: R,
): Crash<F, R> => {
  let count = 0;
  let left = Number.POSITIVE_INFINITY;
  let cutting = false;
  let dead = false;
  const crashed = (): Error => new Error('the studio crashed');
  const alive = (): void => {
    if (dead) {
      throw crashed();
    }
  };
  const wrote = (): void => {
    count += 1;
    left -= 1;
    dead = left <= 0;
  };
  const fileCall = (key: string, call: (...args: never[]) => unknown) => {
    if (key === 'moveIn') {
      return async (source: string, target: string): Promise<void> => {
        alive();
        if (cutting && left === 1) {
          await files.copyIn(source, target); // the link was made; the unlink never ran
          wrote();
          throw crashed();
        }
        await files.moveIn(source, target);
        wrote();
      };
    }
    return async (...args: never[]): Promise<unknown> => {
      alive();
      const out = await call(...args);
      if (FILE_WRITES.has(key)) {
        wrote();
      }
      return out;
    };
  };
  const rowCall =
    (writes: ReadonlySet<string>) =>
    (key: string, call: (...args: never[]) => unknown) =>
    (...args: never[]): unknown => {
      alive();
      const out = call(...args);
      if (writes.has(key)) {
        wrote();
      }
      return out;
    };
  const wrap = <T extends object>(
    target: T,
    make: (key: string, call: (...args: never[]) => unknown) => unknown,
  ): T =>
    Object.fromEntries(
      Object.entries(target).map(([key, value]: [string, unknown]) => [
        key,
        typeof value === 'function' ? make(key, value as (...args: never[]) => unknown) : value,
      ]),
    ) as T;
  return {
    files: wrap(files, fileCall),
    frames: wrap(frames, rowCall(ROW_WRITES)),
    watch: (target, writes) => wrap(target, rowCall(new Set(writes))),
    writes: () => count,
    dieAfter: (writes, cut = false) => {
      left = writes;
      cutting = cut;
    },
    restart: () => {
      dead = false;
      left = Number.POSITIVE_INFINITY;
      cutting = false;
    },
  };
};
