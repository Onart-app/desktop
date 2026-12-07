import { open } from 'node:fs/promises';

import type { LogTailPort } from './ports.ts';

/** How many bytes from the end of the log are read: enough for the lines of a failed start. */
const TAIL_BYTES = 16 * 1024;
/** How many lines the error window shows. */
const TAIL_LINES = 40;

/**
 * The last `maxLines` non-empty lines of `text`. When `cut` says the text starts in the middle of
 * the file, its first line is dropped: it is a fragment.
 */
export const lastLines = (text: string, maxLines: number, cut: boolean): string => {
  const lines = text.split(/\r?\n/);
  if (cut) lines.shift();
  return lines
    .filter((line) => line.trim() !== '')
    .slice(-maxLines)
    .join('\n');
};

/**
 * Reads the end of a text file: the last 16 KB, at most 40 lines. A missing or unreadable file
 * is an empty tail, never an error: the window then shows the message alone.
 */
export const fileLogTail = (): LogTailPort => ({
  tail: async (file) => {
    try {
      const handle = await open(file, 'r');
      try {
        const { size } = await handle.stat();
        const start = Math.max(0, size - TAIL_BYTES);
        const buffer = Buffer.alloc(size - start);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
        return lastLines(buffer.toString('utf8', 0, bytesRead), TAIL_LINES, start > 0);
      } finally {
        await handle.close();
      }
    } catch {
      return '';
    }
  },
});
