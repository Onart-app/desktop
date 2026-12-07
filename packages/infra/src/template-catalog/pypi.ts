import { createHash } from 'node:crypto';

import { AppError } from '@onart/contracts';

/** The most a wheel may weigh; the templates index is a few MiB, so more is not that package. */
export const MAX_WHEEL_BYTES = 128 * 1024 * 1024;

/** One PyPI call or wheel download may take this long. */
const REQUEST_TIMEOUT_MS = 120_000;

/** A version as PyPI spells it; it becomes part of a cached file's name. */
const VERSION = /^[\w.!+-]{1,64}$/;

/** One wheel as PyPI lists it. */
export interface PypiWheel {
  readonly name: string;
  readonly version: string;
  readonly filename: string;
  readonly url: string;
  /** The sha256 (hex) PyPI lists for the file. */
  readonly sha256: string;
}

const failure = (message: string, reason: 'http' | 'format', details: object = {}): AppError =>
  new AppError('INTERNAL', message, { details: { reason, ...details } });

/** The wheel file of PyPI's JSON `urls`, when one has the fields the studio reads. */
function wheelOf(urls: unknown): { filename: string; url: string; sha256: string } | undefined {
  for (const one of Array.isArray(urls) ? (urls as unknown[]) : []) {
    const file = one as {
      packagetype?: unknown;
      filename?: unknown;
      url?: unknown;
      digests?: { sha256?: unknown };
    } | null;
    const sha256 = file?.digests?.sha256;
    if (
      file?.packagetype === 'bdist_wheel' &&
      typeof file.filename === 'string' &&
      typeof file.url === 'string' &&
      typeof sha256 === 'string' &&
      /^[0-9a-f]{64}$/.test(sha256)
    ) {
      return { filename: file.filename, url: file.url, sha256 };
    }
  }
  return undefined;
}

/**
 * The wheel of a PyPI package: `version` when given, else the latest release. Reads PyPI's JSON API only.
 * @throws {AppError} `INTERNAL` (`reason` `http` or `format`) when PyPI answers badly; a network failure is the `fetch` error itself.
 */
export async function pypiWheel(
  fetchImpl: typeof fetch,
  name: string,
  version?: string,
): Promise<PypiWheel> {
  const path = version === undefined ? `${name}/json` : `${name}/${version}/json`;
  const response = await fetchImpl(`https://pypi.org/pypi/${path}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw failure(`PyPI answered ${String(response.status)} for ${name}`, 'http', {
      status: response.status,
    });
  }
  const answer = (await response.json()) as { info?: { version?: unknown }; urls?: unknown };
  const file = wheelOf(answer.urls);
  const found = version ?? answer.info?.version;
  if (file === undefined || typeof found !== 'string' || !VERSION.test(found)) {
    throw failure(`${name} has no wheel on PyPI`, 'format');
  }
  return { name, version: found, ...file };
}

/** The sha256 of some bytes, hex. */
export const sha256Hex = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

/** A response's bytes, refused by its `content-length` before any is read, and read no further than the cap otherwise. */
async function readCapped(response: Response, wheel: PypiWheel): Promise<Uint8Array> {
  const tooLarge = (): AppError =>
    failure(`${wheel.filename} is larger than ${String(MAX_WHEEL_BYTES)} bytes`, 'format');
  if (Number(response.headers.get('content-length')) > MAX_WHEEL_BYTES) {
    await response.body?.cancel();
    throw tooLarge();
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of (response.body ?? []) as AsyncIterable<Uint8Array>) {
    total += chunk.byteLength;
    if (total > MAX_WHEEL_BYTES) {
      throw tooLarge(); // leaving the loop cancels the stream
    }
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/**
 * The wheel's bytes, checked against the sha256 PyPI lists.
 * @throws {AppError} `INTERNAL` (`reason` `http` or `format`) when the download fails, is too large or is not the listed file.
 */
export async function downloadWheel(
  fetchImpl: typeof fetch,
  wheel: PypiWheel,
): Promise<Uint8Array> {
  const response = await fetchImpl(wheel.url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) {
    throw failure(`${wheel.url} answered ${String(response.status)}`, 'http', {
      status: response.status,
    });
  }
  const bytes = await readCapped(response, wheel);
  const actual = sha256Hex(bytes);
  if (actual !== wheel.sha256) {
    throw failure(
      `${wheel.filename}: sha256 ${actual} is not the ${wheel.sha256} PyPI lists`,
      'format',
    );
  }
  return bytes;
}
