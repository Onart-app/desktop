import type { ActFlip } from './act-history.ts';

/** How a swap reads what stands now and writes a value. Both may be async; a failure is rethrown (the store tells it). */
export interface SwapIo<T> {
  /** What stands now, read when the flip runs, never when the act was made. */
  read: () => Promise<T> | T;
  /** Puts `value` in place. */
  write: (value: T) => Promise<void> | void;
}

/**
 * The two sides of an act that replaced one value with another («a flip swaps»): `undo` reads what stands now, writes
 * `replaced` (the value the act replaced) and keeps what it read; `redo` writes that. So an old row never throws away what the user
 * did after it (a comment A→B→C: the row of B writes A, and its redo writes C). A failed read or write rethrows and keeps nothing,
 * so the row stays as it was.
 */
export function swapFlips<T>(replaced: T, io: SwapIo<T>): { undo: ActFlip; redo: ActFlip } {
  const kept: { value: T | undefined; has: boolean } = { value: undefined, has: false };
  return {
    undo: async () => {
      const current = await io.read();
      await io.write(replaced);
      kept.value = current;
      kept.has = true;
    },
    redo: async () => {
      if (kept.has) {
        await io.write(kept.value as T);
      }
    },
  };
}
