/** The slot of one background run (an install, a gallery move): its abort signal and the promise that ends it. */
export interface RunSlot {
  readonly controller: AbortController;
  /** Resolves when the run has ended and the slot is free. */
  readonly done: Promise<void>;
  /** Ends the run: resolves {@link RunSlot.done}. */
  readonly release: () => void;
}

/** A fresh, unreleased slot. */
export const newRunSlot = (): RunSlot => {
  let release!: () => void;
  const done = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { controller: new AbortController(), done, release };
};

/** The line a failed run tells: the error's message trimmed, or `fallback` when it has none. */
export const failureText = (error: unknown, fallback: string): string => {
  const message = error instanceof Error ? error.message.trim() : String(error);
  return message === '' ? fallback : message;
};
