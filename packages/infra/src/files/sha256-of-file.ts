import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

/**
 * The sha256 of a file as lowercase hex, streamed in 4 MiB pieces so a multi-gigabyte model never sits in memory.
 * @throws {Error} an `AbortError` when `signal` aborts (also when it was aborted before the call); the filesystem's own error when the file cannot be read.
 */
export async function sha256OfFile(path: string, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const hash = createHash('sha256');
  const stream = createReadStream(path, {
    highWaterMark: 4 * 1024 * 1024,
    ...(signal === undefined ? {} : { signal }),
  });
  for await (const chunk of stream) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}
