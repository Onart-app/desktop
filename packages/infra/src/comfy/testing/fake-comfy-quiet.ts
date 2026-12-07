/** The fake engine's levers for a prompt that is busy and says nothing, and a queue that does not answer. */
export interface QuietState {
  /** The next prompt's messages wait for `released`; `ask` tells `silentRun`'s `asked` at the first queue read. */
  run: { readonly released: Promise<void>; readonly ask: () => void } | undefined;
  /** Tells `asked` once, at the first queue read after the quiet prompt was posted. */
  asking: (() => void) | undefined;
  /** `GET /queue` is never answered. */
  queueHeld: boolean;
}

/** A fresh state: nothing quiet. */
export const makeQuiet = (): QuietState => ({
  run: undefined,
  asking: undefined,
  queueHeld: false,
});

/** Makes the next prompt run silent until `release`; `asked` resolves at the first `GET /queue` after that. */
const silentRun = (quiet: QuietState): { release(): void; readonly asked: Promise<void> } => {
  let release: () => void = () => undefined;
  let ask: () => void = () => undefined;
  const released = new Promise<void>((done) => {
    release = done;
  });
  const asked = new Promise<void>((done) => {
    ask = done;
  });
  quiet.run = { released, ask };
  return { release, asked };
};

/**
 * Hands a prompt's `deliver` to the engine: at once (next turn) for an ordinary prompt, after `release` for a quiet one, which also
 * starts waiting for the queue read that `asked` reports.
 */
export const deliverOrHold = (quiet: QuietState, deliver: () => void): void => {
  const held = quiet.run;
  quiet.run = undefined;
  if (held === undefined) {
    setImmediate(deliver);
    return;
  }
  quiet.asking = held.ask;
  void held.released.then(deliver);
};

/** The levers a test turns, over the state: the quiet prompt and the held queue. */
export const quietKnobs = (
  quiet: QuietState,
): { silentRun: () => ReturnType<typeof silentRun>; holdQueue: () => void } => ({
  silentRun: () => silentRun(quiet),
  holdQueue: () => {
    quiet.queueHeld = true;
  },
});

/**
 * A `GET /queue` came in: tells `asked` once, then, when the queue is held, waits for ever (the caller's own timeout ends the
 * call). Any other request passes.
 */
export const onQueueRead = async (
  quiet: QuietState,
  method: string,
  path: string,
): Promise<void> => {
  if (method !== 'GET' || path !== '/queue') {
    return;
  }
  quiet.asking?.();
  quiet.asking = undefined;
  if (quiet.queueHeld) {
    await new Promise<never>(() => undefined);
  }
};
