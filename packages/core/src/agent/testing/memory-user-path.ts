import type { UserPath } from '../application/ports.ts';

/** An in-memory user PATH: what it holds, how many times it was written, and an optional failure to throw. */
export interface MemoryUserPath extends UserPath {
  /** The stored text now. */
  text: string | undefined;
  /** The writes so far, in order. */
  readonly writes: string[];
  /** When set, `read` and `write` throw it. */
  failure: Error | undefined;
}

/** A fake {@link UserPath} holding `text`; like the real one it refuses a write whose `previous` is not what it holds. */
export const makeMemoryUserPath = (text?: string): MemoryUserPath => {
  const memory: MemoryUserPath = {
    text,
    writes: [],
    failure: undefined,
    read: () =>
      memory.failure === undefined ? Promise.resolve(memory.text) : Promise.reject(memory.failure),
    write: (next, previous) => {
      if (memory.failure !== undefined) {
        return Promise.reject(memory.failure);
      }
      if (previous !== memory.text) {
        return Promise.reject(new Error('the PATH changed since it was read'));
      }
      memory.text = next;
      memory.writes.push(next);
      return Promise.resolve();
    },
  };
  return memory;
};
