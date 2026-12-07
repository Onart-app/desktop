/** A drop a test owes the request in flight: it happens once the downloader has read `bytes` of the body. */
interface OwedCut {
  readonly bytes: number;
  readonly cut: () => void;
}

/** What {@link makeCutAfterRead} gives a test. */
export interface CutAfterRead {
  /** `fetch` for the downloader under test: it tells the cut when the downloader has taken the bytes it was owed. */
  readonly fetch: typeof fetch;
  /** The next body is cut by `cut` as soon as the downloader has read `bytes` of it. */
  owe(bytes: number, cut: () => void): void;
  /** Forgets a cut that was never taken. */
  forget(): void;
}

/**
 * A `fetch` for tests of a download that drops: a connection destroyed on a timer takes the bytes the client has not read yet
 * with it, and a client under load had read none. The body is read on demand, so the owed cut runs on the turn after the
 * chunk that completed the bytes reached the downloader (it is in hand by then, whatever the load).
 */
export const makeCutAfterRead = (): CutAfterRead => {
  let owed: OwedCut | undefined;
  const observed: typeof fetch = async (input, init) => {
    const response = await fetch(input, init);
    const reader = response.body?.getReader() as
      ReadableStreamDefaultReader<Uint8Array> | undefined;
    if (reader === undefined) {
      return response;
    }
    let got = 0;
    const body = new ReadableStream<Uint8Array>(
      {
        pull: async (controller) => {
          const { done, value } = await reader.read();
          if (done) {
            controller.close();
            return;
          }
          controller.enqueue(value);
          got += value.length;
          if (owed !== undefined && got >= owed.bytes) {
            const { cut } = owed;
            owed = undefined;
            setImmediate(cut);
          }
        },
        cancel: (reason) => reader.cancel(reason),
      },
      { highWaterMark: 0 },
    );
    // what `fetch` knew of the answer survives the rewrap: the downloader tells a redirect's refusal from the host's own by it
    return Object.defineProperty(
      new Response(body, { status: response.status, headers: response.headers }),
      'redirected',
      { value: response.redirected },
    );
  };
  return {
    fetch: observed,
    owe: (bytes, cut) => {
      owed = { bytes, cut };
    },
    forget: () => {
      owed = undefined;
    },
  };
};
