/**
 * The body of a held file of the fake Hugging Face (`FakeHf.hold`, `FakeHf.holdStill`): half of the file, then either filler or nothing,
 * and never the end until the client leaves.
 */
import type { ServerResponse } from 'node:http';

/** The filler a held body sends at a time. */
const FILLER_BYTES = 100;

/**
 * Sends half of the body, then, unless `still`, pieces of filler, never the end, until the client leaves: the filler stops one byte
 * short of the announced length, so a body smaller than a few pieces is held open too, not completed by its own filler. A `still` body
 * sends nothing after its half, so the bytes a client has received stay put.
 */
export const holdOpen = (response: ServerResponse, bytes: Buffer, still: boolean): void => {
  response.writeHead(200, {
    'content-type': 'application/octet-stream',
    'content-length': bytes.length,
  });
  let sent = Math.floor(bytes.length / 2);
  response.write(bytes.subarray(0, sent));
  if (still) {
    return;
  }
  const timer = setInterval(() => {
    const piece = Math.min(FILLER_BYTES, bytes.length - 1 - sent);
    if (piece > 0) {
      sent += piece;
      response.write(Buffer.alloc(piece));
    }
  }, 20);
  response.on('close', () => {
    clearInterval(timer);
  });
};
