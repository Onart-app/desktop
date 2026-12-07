import { AppError } from '@onart/contracts';

import { cancelBody, readSlice } from './hf-body.ts';
import { hubFailure } from './hf-errors.ts';
import { resolveUrl } from './hf-urls.ts';

import type { Call, HfHttp } from './hf-http.ts';
import type { HubClient, LlmHubClient } from '@onart/core';

/** The longest safetensors header read, and the longest range of a file `rangeBytes` gives; larger files are not LoRAs. */
const MAX_HEADER_BYTES = 8 * 1024 * 1024;
/** The longest README read; the rest is dropped. */
const MAX_README_BYTES = 256 * 1024;
/** The largest picture fetched. */
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;

/** Reads a byte range of a file: 206 as sent, or a 200 (no `Range` support) sliced and cancelled. */
async function readRange(
  call: Call,
  url: string,
  range: { start: number; length: number; tooShort?: string },
): Promise<Uint8Array> {
  const { start, length } = range;
  const response = await call.get(url, {
    headers: { range: `bytes=${String(start)}-${String(start + length - 1)}` },
    accept: [416],
    gatedOn401: true,
  });
  if (response.status === 416) {
    throw hubFailure('format', range.tooShort ?? 'The file is shorter than a safetensors header');
  }
  const { bytes } = await readSlice(response, response.status === 206 ? 0 : start, length);
  return bytes;
}

/** The size a safetensors file declares for its JSON header (a u64, little endian). */
function headerLength(prefix: Uint8Array): number {
  if (prefix.length < 8) {
    throw hubFailure('format', 'Not a safetensors file: shorter than 8 bytes');
  }
  const size = new DataView(prefix.buffer, prefix.byteOffset, 8).getBigUint64(0, true);
  if (size > BigInt(MAX_HEADER_BYTES)) {
    throw hubFailure('too-large', 'The safetensors header is over 8 MiB', {
      bytes: size.toString(),
    });
  }
  if (size === 0n) {
    throw hubFailure('format', 'Not a safetensors file: an empty header');
  }
  return Number(size);
}

const isObject = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Parses a header's bytes as a JSON object. */
function headerJson(bytes: Uint8Array): unknown {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (isObject(parsed)) {
      return parsed;
    }
  } catch {
    // fall through to the failure below
  }
  throw hubFailure('format', 'Not a safetensors file: the header is not a JSON object');
}

/** Why an answer is not a picture to take, or `undefined`: not an image, or declared over 30 MB. */
const imageFailure = (type: string, declared: number): AppError | undefined => {
  if (!type.toLowerCase().startsWith('image/')) {
    return hubFailure('format', 'The picture is not an image', { contentType: type });
  }
  return declared > MAX_IMAGE_BYTES
    ? hubFailure('too-large', 'The picture is over 30 MB', { bytes: declared })
    : undefined;
};

/** Refuses an answer that is not an image, or that says it is over 30 MB, before its body is read. */
async function checkImage(response: Response): Promise<void> {
  const failure = imageFailure(
    response.headers.get('content-type') ?? '',
    Number(response.headers.get('content-length') ?? 0),
  );
  if (failure !== undefined) {
    await cancelBody(response);
    throw failure;
  }
}

/** The length of bytes `from`..`to` (inclusive), or the `INVALID_INPUT` for a range that is not one. */
function rangeLength(from: number, to: number): number {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to < from) {
    throw new AppError('INVALID_INPUT', `${String(from)}-${String(to)} is not a byte range`);
  }
  const length = to - from + 1;
  if (length > MAX_HEADER_BYTES) {
    throw hubFailure('too-large', 'The byte range is over 8 MiB', { bytes: length });
  }
  return length;
}

/** The README, header, picture and byte-range calls of `HubClient` and `LlmHubClient`. */
export function makeFileReaders(
  http: HfHttp,
  baseUrl: string,
  timeoutMs: number,
): Pick<HubClient, 'readme' | 'header' | 'image'> & Pick<LlmHubClient, 'rangeBytes'> {
  return {
    // the port's call has six arguments; one rest tuple keeps the function within the parameter limit
    rangeBytes: async (...call: Parameters<LlmHubClient['rangeBytes']>) => {
      const [id, revision, path, from, to, signal] = call;
      const length = rangeLength(from, to);
      const url = resolveUrl(baseUrl, id, revision, path);
      return http.run(
        async (inner) =>
          readRange(inner, url, {
            start: from,
            length,
            tooShort: 'The file is shorter than the range asked for',
          }),
        { signal },
      );
    },
    readme: async (id, revision, signal) => {
      const url = resolveUrl(baseUrl, id, revision, 'README.md');
      return http.run(
        async (call) => {
          const response = await call.get(url, { accept: [404], gatedOn401: true });
          if (response.status === 404) {
            await cancelBody(response);
            return null;
          }
          const { bytes } = await readSlice(response, 0, MAX_README_BYTES);
          return new TextDecoder('utf-8').decode(bytes);
        },
        { signal },
      );
    },
    header: async (id, revision, path, signal) => {
      const url = resolveUrl(baseUrl, id, revision, path);
      return http.run(
        async (call) => {
          const length = headerLength(await readRange(call, url, { start: 0, length: 8 }));
          const body = await readRange(call, url, { start: 8, length });
          if (body.length < length) {
            throw hubFailure('format', 'The file ends inside its safetensors header');
          }
          return headerJson(body);
        },
        { signal },
      );
    },
    image: async (url, signal) =>
      http.run(
        async (call) => {
          const response = await call.get(url, { gatedOn401: true });
          await checkImage(response);
          const { bytes, exceeded } = await readSlice(response, 0, MAX_IMAGE_BYTES);
          if (exceeded) {
            throw hubFailure('too-large', 'The picture is over 30 MB');
          }
          return bytes;
        },
        { signal, timeoutMs: timeoutMs * 4 },
      ),
  };
}
