import type { RegisteredFolder } from '../application/ports.ts';

/** An in-memory {@link RegisteredFolder}: the folder it holds and how many times it was written. */
export interface MemoryRegisteredFolder extends RegisteredFolder {
  /** The folder recorded now. */
  folder: string | undefined;
  /** The writes so far, in order. */
  readonly writes: string[];
}

/** A fake {@link RegisteredFolder} holding `folder`. */
export const makeMemoryRegisteredFolder = (folder?: string): MemoryRegisteredFolder => {
  const memory: MemoryRegisteredFolder = {
    folder,
    writes: [],
    read: () => Promise.resolve(memory.folder),
    write: (next) => {
      memory.folder = next;
      memory.writes.push(next);
      return Promise.resolve();
    },
  };
  return memory;
};
