import { createHash } from 'node:crypto';

/** The sha256 of a string as lowercase hex: what a fake file table answers for a file made with that content. */
export const sha256OfText = (content: string): string =>
  createHash('sha256').update(content).digest('hex');

/** A file of a {@link SpecFiles} table: the path as it was put and what the test said about it. */
export interface SpecFile<Spec> {
  readonly path: string;
  readonly spec: Spec;
}

/** The table behind an in-memory file port: files by path (compared case-insensitively, as Windows does) and their hashing. */
export interface SpecFiles<Spec> {
  /** Puts or replaces a file; a replaced file hashes fine again. */
  readonly put: (path: string, spec: Spec) => void;
  readonly remove: (path: string) => void;
  /** Makes `hash` of `path` fail from now on. */
  readonly failHash: (path: string) => void;
  /** Paths that were hashed, in order. */
  readonly hashed: string[];
  /** The file at `path`, or undefined. */
  readonly find: (path: string) => SpecFile<Spec> | undefined;
  /** Every file, in the order they were put. */
  readonly all: () => IterableIterator<SpecFile<Spec>>;
  /** Records `path`, then answers the file's sha256, or rejects when it is missing or marked failing. */
  readonly hash: (path: string) => Promise<string>;
}

/**
 * The table every in-memory file fake (`models`, `loras`, `llm-runtime`) is built on; `hashOf` reads a file's sha256 from its
 * spec. A fake adds its own scan and reads on top.
 */
export const makeSpecFiles = <Spec>(hashOf: (spec: Spec) => string): SpecFiles<Spec> => {
  const files = new Map<string, SpecFile<Spec>>();
  const failing = new Set<string>();
  const hashed: string[] = [];
  const key = (path: string): string => path.toLowerCase();
  return {
    hashed,
    put: (path, spec) => {
      failing.delete(key(path));
      files.set(key(path), { path, spec });
    },
    remove: (path) => {
      files.delete(key(path));
    },
    failHash: (path) => {
      failing.add(key(path));
    },
    find: (path) => files.get(key(path)),
    all: () => files.values(),
    hash: (path) => {
      hashed.push(path);
      const found = files.get(key(path));
      return found === undefined || failing.has(key(path))
        ? Promise.reject(new Error(`cannot hash ${path}`))
        : Promise.resolve(hashOf(found.spec));
    },
  };
};
