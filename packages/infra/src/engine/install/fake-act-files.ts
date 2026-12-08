/**
 * A fake file source for the installer's tests: it writes each file into the folder it is given, checks the pinned size and sha256
 * as the studio's chain does, and never touches the network. Not part of the API.
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';

import { FAKE_COMFY, FAKE_PACK } from './fake-archive.ts';

import type { ActFile, ActFileLanded, ActFiles, ActFilesRequest } from '@onart/core';

/** How the fake behaves; the defaults are a healthy network. */
export interface FakeActFilesOptions {
  /** The bytes of a file (default: the fake ComfyUI and pack archives by their URL, any other file's name as text). */
  readonly bytesOf?: (file: ActFile) => Buffer | undefined;
  /** A file name that fails to arrive as a network that dropped. */
  readonly failOn?: string;
  /** The name of a file whose row is stopped as it is reached: the files before it landed, it ends `CANCELLED`. */
  readonly stopAt?: string;
}

/** The fake source and what it saw. */
export interface FakeActFiles extends ActFiles {
  /** Every request, in order. */
  readonly requests: ActFilesRequest[];
  /** The names of the files that landed, in order, over the whole run. */
  readonly landed: string[];
}

/** The text of a file the fake serves when no bytes were given: its name, so a fixture can pin its sha256. */
const fakeBytesOf = (name: string): Buffer => Buffer.from(name);

/** What the fake serves for `file`, checked against its pin as the chain checks it. */
const servedBytes = (file: ActFile, options: FakeActFilesOptions): Buffer => {
  const archive = [FAKE_COMFY, FAKE_PACK].find((source) => source.url === file.url)?.archive;
  const bytes = options.bytesOf?.(file) ?? archive ?? fakeBytesOf(file.name);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== file.sha256 || bytes.length !== file.bytes) {
    throw new AppError('ENGINE_SUPPLY', `${file.name} is not the pinned file`, {
      details: { reason: 'integrity' },
    });
  }
  return bytes;
};

/** The ends a file of the fake can be given instead of arriving: a stopped row, or a network that dropped. */
const refuseFile = (
  file: ActFile,
  signal: AbortSignal | undefined,
  options: FakeActFilesOptions,
): void => {
  if (signal?.aborted === true || file.name === options.stopAt) {
    throw new AppError('CANCELLED', 'the download was stopped');
  }
  if (file.name === options.failOn) {
    throw new AppError('ENGINE_SUPPLY', `${file.url} could not be reached`, {
      details: { reason: 'network' },
    });
  }
};

/** Makes the fake file source. */
export const makeFakeActFiles = (options: FakeActFilesOptions = {}): FakeActFiles => {
  const requests: ActFilesRequest[] = [];
  const landed: string[] = [];
  return {
    requests,
    landed,
    fetch: async (request) => {
      requests.push(request);
      await mkdir(request.folder, { recursive: true });
      const done: ActFileLanded[] = [];
      for (const [index, file] of request.files.entries()) {
        refuseFile(file, request.signal, options);
        const bytes = servedBytes(file, options);
        const path = join(request.folder, file.name);
        await writeFile(path, bytes);
        landed.push(file.name);
        request.onProgress?.(index, { received: bytes.length, total: bytes.length, percent: 100 });
        done.push({ path, bytes: bytes.length, sha256: file.sha256 });
      }
      return done;
    },
  };
};
