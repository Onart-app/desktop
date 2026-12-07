/** A failure a procedure answers with, in the shape of the typed client's error. */
export interface FakeError {
  code: string;
  message?: string;
  data?: unknown;
}

/** A call that fails as the typed client's error does. */
export const reject = ({ code, message = 'refused', data }: FakeError): Promise<never> =>
  Promise.reject(Object.assign(new Error(message), { code, data }));

/** Holds a procedure: `set` gets the promise it waits for, the returned function lets it answer. */
export function holdGate(set: (gate: Promise<void>) => void): () => void {
  let release = (): void => undefined;
  set(
    new Promise<void>((resolve) => {
      release = resolve;
    }),
  );
  return release;
}

/** What `hubDetail` answers for `repo`: its detail, `NOT_FOUND` when there is none, or the failure the test set (`error`). */
export function detailAnswer<Detail>(
  details: Readonly<Record<string, Detail>>,
  repo: string,
  error: FakeError | null,
): Promise<Detail> {
  if (error !== null) {
    return reject(error);
  }
  const detail = details[repo];
  return detail === undefined
    ? reject({ code: 'NOT_FOUND' })
    : Promise.resolve(structuredClone(detail));
}

/**
 * What `download` answers for a file: `NOT_FOUND` when the repo has none, else the file as it stands once a missing one was queued
 * (`queue` sends the `queued` event and puts the state in step).
 */
export function queueDownload<File extends { state: { state: string } }>(
  file: File | undefined,
  queue: () => void,
): Promise<File> {
  if (file === undefined) {
    return reject({ code: 'NOT_FOUND' });
  }
  if (file.state.state === 'missing') {
    queue();
  }
  return Promise.resolve(structuredClone(file));
}

/** What `cancelDownload` answers: a queued or running file is cancelled (`cancel` sends the `cancelled` event); another is left. */
export function cancelRunning(
  state: string | undefined,
  cancel: () => void,
): Promise<{ cancelled: boolean }> {
  const running = state === 'queued' || state === 'downloading';
  if (running) {
    cancel();
  }
  return Promise.resolve({ cancelled: running });
}

/** The driver that sends a `downloading` event at `received` bytes through a studio's `send`. */
export const progressVia =
  (send: (repo: string, path: string, state: 'downloading', extra: { received: number }) => void) =>
  (repo: string, path: string, received: number): void => {
    send(repo, path, 'downloading', { received });
  };
