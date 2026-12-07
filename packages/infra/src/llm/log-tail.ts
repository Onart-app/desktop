import { open } from 'node:fs/promises';

import type { LlmLogReader } from '@onart/core';
import type { FileHandle } from 'node:fs/promises';

/** The text of `handle` from `fromOffset` (or the last `maxBytes` of that span); `''` when there is none. */
async function sliceOf(handle: FileHandle, fromOffset: number, maxBytes: number): Promise<string> {
  const { size } = await handle.stat();
  if (size <= fromOffset || maxBytes <= 0) {
    return '';
  }
  const start = Math.max(fromOffset, size - maxBytes);
  const buffer = Buffer.alloc(size - start);
  const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
  return buffer.subarray(0, bytesRead).toString('utf8');
}

/**
 * core's `LlmLogReader`: the end of `llm.log` for the failure words. It reads from the byte the
 * run started at (`fromOffset`) to the end, or the last `maxBytes` of that span when it is longer, and decodes it as
 * UTF-8 (a multi-byte character cut by the window becomes `�`). A missing file, an unreadable one, or a file shorter
 * than `fromOffset` (it was rotated since) reads as `''`; nothing here throws.
 */
export const makeLogTail = (): LlmLogReader => ({
  tail: async (file, fromOffset, maxBytes) => {
    const handle = await open(file, 'r').catch(() => undefined);
    if (handle === undefined) {
      return '';
    }
    try {
      return await sliceOf(handle, fromOffset, maxBytes);
    } catch {
      return '';
    } finally {
      await handle.close();
    }
  },
});
