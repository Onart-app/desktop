/**
 * Reads the end of a log file for `GET /logs`: the last N lines of at most the last
 * {@link LOG_TAIL_BYTES} bytes. A missing or unreadable file is an empty text, never an error. The
 * path is built by the route from a fixed table, never taken from a request.
 */
import { open } from 'node:fs/promises';

import { lastLines } from '../log-tail.ts';

/** How much of the end of a file is read: enough for 5000 lines of a typical log. */
export const LOG_TAIL_BYTES = 1024 * 1024;

/** The last `lines` non-empty lines of the text file at `file`. */
export const readLogTail = async (file: string, lines: number): Promise<string> => {
  try {
    const handle = await open(file, 'r');
    try {
      const { size } = await handle.stat();
      const start = Math.max(0, size - LOG_TAIL_BYTES);
      const buffer = Buffer.alloc(size - start);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
      return lastLines(buffer.toString('utf8', 0, bytesRead), lines, start > 0);
    } finally {
      await handle.close();
    }
  } catch {
    return '';
  }
};
