import { open } from 'node:fs/promises';

/**
 * The first `n` bytes of a file, or all of it when it is shorter: enough for a GGUF header (the facts are in the
 * first 64 KiB). Read-only.
 * @throws {Error} the filesystem's own error when the file cannot be opened; the caller decides what a missing file means.
 */
export async function readFileHead(path: string, n: number): Promise<Uint8Array> {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(n);
    const { bytesRead } = await handle.read(buffer, 0, n, 0);
    return new Uint8Array(buffer.buffer, buffer.byteOffset, bytesRead);
  } finally {
    await handle.close();
  }
}
