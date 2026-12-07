import { open, stat } from 'node:fs/promises';
import { relative } from 'node:path';

import { AppError } from '@onart/contracts';

import { sha256OfFile } from '../files/sha256-of-file.ts';
import { walkFiles } from '../files/walk-files.ts';

import type { LoraFile, LoraFiles } from '@onart/core';

/** The largest safetensors header read (the format caps it at 100 MB; a LoRA's is ~1 MB). */
const MAX_HEADER_BYTES = 64 * 1024 * 1024;

const isLoraName = (name: string): boolean => name.toLowerCase().endsWith('.safetensors');

const notSafetensors = (why: string): AppError =>
  new AppError('INVALID_INPUT', `Not a safetensors file: ${why}`);

/** Reads the JSON header of a safetensors file: u64 length, then that many bytes. */
async function readHeader(path: string): Promise<unknown> {
  const handle = await open(path, 'r').catch((error: unknown) => {
    throw new AppError('INTERNAL', `Cannot open ${path}: ${String(error)}`, { cause: error });
  });
  try {
    const { size } = await handle.stat();
    const prefix = Buffer.alloc(8);
    const { bytesRead } = await handle.read(prefix, 0, 8, 0);
    if (bytesRead < 8) {
      throw notSafetensors('shorter than its length prefix');
    }
    const length = prefix.readBigUInt64LE(0);
    if (length === 0n || length > BigInt(MAX_HEADER_BYTES) || length + 8n > BigInt(size)) {
      throw notSafetensors('the header length is out of range');
    }
    const body = Buffer.alloc(Number(length));
    await handle.read(body, 0, body.length, 8);
    try {
      return JSON.parse(body.toString('utf8')) as unknown;
    } catch {
      throw notSafetensors('the header is not JSON');
    }
  } finally {
    await handle.close();
  }
}

/**
 * core's `LoraFiles` over node:fs: strictly read-only (a directory listing, the first bytes of a
 * file, one pass to hash it). Names are relative to their folder with `\` separators.
 */
export const makeLoraFiles = (): LoraFiles => ({
  scan: async (folders) => {
    const files: LoraFile[] = [];
    for (const [index, folder] of folders.entries()) {
      for (const path of await walkFiles(folder, isLoraName)) {
        const info = await stat(path).catch(() => undefined);
        if (info?.isFile() === true) {
          files.push({
            name: relative(folder, path).replaceAll('/', '\\'),
            path,
            sizeBytes: info.size,
            mtimeMs: Math.floor(info.mtimeMs),
            folder: index,
          });
        }
      }
    }
    return files;
  },
  readHeader,
  hash: sha256OfFile,
});
