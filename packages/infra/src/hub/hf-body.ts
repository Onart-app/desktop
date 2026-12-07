import type { ReadableStreamReadResult } from 'node:stream/web';

/** The body's chunks in order; ends the stream (cancels the rest) when the consumer stops early. */
async function* chunksOf(response: Response): AsyncGenerator<Uint8Array> {
  const { body } = response;
  if (body === null) {
    return;
  }
  const reader = body.getReader();
  try {
    for (;;) {
      const next = (await reader.read()) as ReadableStreamReadResult<Uint8Array>;
      if (next.done) {
        return;
      }
      yield next.value;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

/** Collects bytes from `skip` on, up to `take` of them. */
function makeSlicer(
  skip: number,
  take: number,
): {
  /** Takes the next chunk; true once the body is known to hold more than `skip + take` bytes. */
  push(chunk: Uint8Array): boolean;
  bytes(): Uint8Array;
} {
  const pieces: Uint8Array[] = [];
  let seen = 0;
  let kept = 0;
  return {
    push: (chunk) => {
      const from = Math.max(0, skip - seen);
      seen += chunk.length;
      const piece = chunk.subarray(from, from + take - kept);
      pieces.push(piece);
      kept += piece.length;
      return from + piece.length < chunk.length;
    },
    bytes: () => {
      const all = new Uint8Array(kept);
      let offset = 0;
      for (const piece of pieces) {
        all.set(piece, offset);
        offset += piece.length;
      }
      return all;
    },
  };
}

/**
 * Reads at most `take` bytes of a response body after skipping `skip`, then cancels the rest of the stream. The
 * skipped bytes are read and dropped (a server that ignored `Range` and sent the whole file with a 200).
 * `exceeded` is true when the body had more than `skip + take` bytes.
 */
export async function readSlice(
  response: Response,
  skip: number,
  take: number,
): Promise<{ bytes: Uint8Array; exceeded: boolean }> {
  const slicer = makeSlicer(skip, take);
  let exceeded = false;
  for await (const chunk of chunksOf(response)) {
    exceeded = slicer.push(chunk);
    if (exceeded) {
      break;
    }
  }
  return { bytes: slicer.bytes(), exceeded };
}

/** Drops the rest of a body that will not be read. */
export const cancelBody = (response: Response): Promise<void> | undefined =>
  response.body?.cancel();
