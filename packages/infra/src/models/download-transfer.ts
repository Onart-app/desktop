import { open } from 'node:fs/promises';

import { retryAfter } from '../hub/hf-rate.ts';
import { codeOf, failure, messageOf, Transient } from './download-errors.ts';
import { discardPart, hashed } from './download-job.ts';

import type { Job } from './download-job.ts';
import type { FileHandle } from 'node:fs/promises';

/** The slice of a web stream reader this module uses. */
interface BodyReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel(): Promise<void>;
}

/** Writes the whole chunk (a file handle may write less than asked); a failure is final (`io`). */
const writeAll = async (handle: FileHandle, chunk: Uint8Array, path: string): Promise<void> => {
  try {
    let offset = 0;
    while (offset < chunk.length) {
      const { bytesWritten } = await handle.write(chunk, offset, chunk.length - offset);
      offset += bytesWritten;
    }
  } catch (error) {
    throw failure('INTERNAL', `Could not write ${path}: ${messageOf(error)}`, {
      reason: 'io',
      cause: error,
      details: { code: codeOf(error) },
    });
  }
};

/** `Content-Range: bytes <start>-<end>/<total|*>` → start and total (undefined for `*`). */
const parseContentRange = (
  header: string | null,
): { start: number; total: number | undefined } | undefined => {
  const match = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(header ?? '');
  return match === null
    ? undefined
    : { start: Number(match[1]), total: match[3] === '*' ? undefined : Number(match[3]) };
};

/** The upstream file is not the pinned one: the `.part` is useless, the download stops. */
const changedUpstream = async (job: Job, message: string, actualBytes?: number): Promise<never> => {
  await discardPart(job);
  throw failure('INTERNAL', message, {
    reason: 'integrity',
    details: { expectedBytes: job.source.bytes, actualBytes },
  });
};

/** A 206 must continue exactly where the `.part` ends, in the pinned file. */
const checkPartial = async (job: Job, response: Response, have: number): Promise<void> => {
  const range = parseContentRange(response.headers.get('content-range'));
  if (range?.start !== have || (range.total !== undefined && range.total !== job.source.bytes)) {
    await discardPart(job);
    throw new Transient('http', 'The server answered a different range than asked');
  }
  const length = Number(response.headers.get('content-length') ?? job.source.bytes - have);
  if (length !== job.source.bytes - have) {
    await changedUpstream(job, `${job.name} has changed upstream (size)`);
  }
};

/** How long the answer's `Retry-After` asks to wait, as the option a `Transient` takes; nothing when it names none. */
const waitOf = (response: Response): { retryAfterMs?: number } => {
  const now = Date.now();
  const until = retryAfter(response, now);
  return until === undefined ? {} : { retryAfterMs: Math.max(0, until - now) };
};

/** The source's own words for a refusal (Hugging Face's `X-Error-Message`), cut short; `undefined` when it gave none. */
const sourceReasonOf = (response: Response): string | undefined => {
  const text = response.headers.get('x-error-message')?.trim();
  return text === undefined || text === '' ? undefined : text.slice(0, SOURCE_REASON_MAX);
};

/** The most characters of a source's refusal the studio keeps. */
const SOURCE_REASON_MAX = 300;

/** Whether the answer is the pinned URL's own host refusing a request that carried the key (a 403 after a redirect is the CDN's expired link, and is retried). */
const refusedKey = (response: Response, sentKey: boolean): boolean =>
  sentKey && (response.status === 401 || response.status === 403) && !response.redirected;

/** What the attempt learnt of the key: whether it was sent, and the host's words when a 401 refused it (the request was then made without it). */
interface KeyFact {
  readonly sent: boolean;
  readonly refused?: string | undefined;
}

/**
 * The statuses with which a source that takes a key (the hosts of `sourceAuthorization`) turns down a request made without one: Civitai
 * answers 401 or 403; Hugging Face 401 for a gated or private repo (a 403 of its own is not a key's want, and is retried). Any other host's
 * refusal is no key's want either.
 */
const KEY_REFUSALS: Readonly<Record<string, readonly number[]>> = {
  'civitai.com': [401, 403],
  'huggingface.co': [401],
};

/** The host of `url` when it parses, else an empty string. */
const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

/** Whether the answer is the pinned URL's own host, one that takes a key, turning down a request that carried none: it wants one (a refusal after a redirect is the CDN's expired link, and is retried). */
const wantsKey = (job: Job, response: Response, sentKey: boolean): boolean =>
  !sentKey &&
  !response.redirected &&
  (KEY_REFUSALS[hostOf(job.source.url)] ?? []).includes(response.status);

/** What a status that is neither 200 nor 206 means: retry with a fresh request (after the wait the server asked for), or stop. */
const refuse = async (job: Job, response: Response, key: KeyFact): Promise<never> => {
  const { status } = response;
  if (wantsKey(job, response, key.sent)) {
    throw failure('CONFLICT', `The source wants a key for ${job.name} (${String(status)})`, {
      reason: 'gated',
      details: { status },
    });
  }
  if (refusedKey(response, key.sent)) {
    const reason = key.refused ?? sourceReasonOf(response);
    throw failure('CONFLICT', `The source refused the key for ${job.name} (${String(status)})`, {
      reason: 'denied',
      details: { status, ...(reason === undefined ? {} : { message: reason }) },
    });
  }
  if (status === 416) {
    await discardPart(job);
    throw new Transient('http', 'The server refused the range; starting over', { status });
  }
  if (status === 404) {
    throw failure('NOT_FOUND', `${job.name} was not found at its source`, {
      reason: 'http',
      details: { status },
    });
  }
  // 403 / 410: the signed URL expired; 429 and 5xx: the server is busy. A new request may work.
  if (status === 403 || status === 410 || status === 429 || status >= 500) {
    throw new Transient('http', `The server answered ${String(status)}`, {
      status,
      ...waitOf(response),
    });
  }
  throw failure('INTERNAL', `The server answered ${String(status)} for ${job.name}`, {
    reason: 'http',
    details: { status },
  });
};

/** A 200 must be the whole pinned file. */
const checkWhole = async (job: Job, response: Response): Promise<void> => {
  const length = Number(response.headers.get('content-length') ?? job.source.bytes);
  if (length !== job.source.bytes) {
    await changedUpstream(
      job,
      `${job.name} is ${String(length)} bytes upstream, the pin says ${String(job.source.bytes)}`,
      length,
    );
  }
};

/**
 * Reads the answer's status and headers. Returns whether the body continues the `.part`
 * (`append`) or replaces it (`restart`: the server ignored Range). Throws `Transient` for what a
 * new request may fix and an `AppError` for what it may not; the body of a refused answer is dropped.
 */
const classify = async (
  job: Job,
  response: Response,
  have: number,
  key: KeyFact,
): Promise<'append' | 'restart'> => {
  try {
    if (response.status === 206) {
      await checkPartial(job, response, have);
      return 'append';
    }
    if (response.status !== 200) {
      return await refuse(job, response, key);
    }
    await checkWhole(job, response);
    return have > 0 ? 'restart' : 'append';
  } catch (error) {
    await response.body?.cancel().catch(() => undefined);
    throw error;
  }
};

/**
 * How many bytes are gathered before one write. A write per network chunk (16–64 KB, each awaited before the next read)
 * held a download to about 3 MB/s on a line that gives 20 MB/s.
 */
const BLOCK_BYTES = 8 * 1024 * 1024;

/** The chunks read but not written yet: they reach the `.part`, the hash and `state.length` together, in order. */
interface Pending {
  chunks: Uint8Array[];
  size: number;
}

/** Writes what `pending` holds as one block, then counts and hashes it. */
const flush = async (job: Job, handle: FileHandle, pending: Pending): Promise<void> => {
  if (pending.size === 0) {
    return;
  }
  const [first] = pending.chunks;
  const block =
    pending.chunks.length === 1 && first !== undefined
      ? first
      : Buffer.concat(pending.chunks, pending.size);
  pending.chunks = [];
  pending.size = 0;
  await writeAll(handle, block, job.part);
  hashed(job, block);
};

/**
 * The next chunk of the body. A stream that breaks (a dropped connection, a cancel) first writes what was read, so the
 * `.part` keeps every byte that arrived and a resume starts at its end.
 */
const readNext = async (
  job: Job,
  reader: BodyReader,
  handle: FileHandle,
  pending: Pending,
): Promise<Uint8Array | undefined> => {
  try {
    const { done, value } = await reader.read();
    return done ? undefined : value;
  } catch (error) {
    await flush(job, handle, pending);
    throw error;
  }
};

/** Copies the body into the `.part` in blocks of {@link BLOCK_BYTES}, hashing as it goes; stops at once on abort. */
const pump = async (job: Job, reader: BodyReader, handle: FileHandle): Promise<void> => {
  const { source, signal, state } = job;
  const pending: Pending = { chunks: [], size: 0 };
  job.report(state.length, source.bytes);
  for (;;) {
    const value = await readNext(job, reader, handle, pending);
    if (value === undefined) {
      await flush(job, handle, pending);
      return;
    }
    if (state.length + pending.size + value.length > source.bytes) {
      await changedUpstream(job, `${job.name} is longer upstream than the pin says`);
    }
    pending.chunks.push(value);
    pending.size += value.length;
    // a cancel keeps what arrived: the block is written before the stop
    if (pending.size >= BLOCK_BYTES || signal?.aborted === true) {
      await flush(job, handle, pending);
    }
    signal?.throwIfAborted();
    job.report(state.length + pending.size, source.bytes);
  }
};

/**
 * The pinned URL's answer to `headers`, with the key `authorize` gives when it gives one. A 401 from the host itself to a request with the
 * key is asked once more without it, so a public file goes on; a gated one stays refused, in the host's words of the first answer.
 */
const ask = async (
  job: Job,
  headers: Record<string, string>,
): Promise<{ response: Response; key: KeyFact }> => {
  const { source, signal } = job;
  const authorization = job.deps.authorize?.(source.url);
  const send = (withKey: boolean): Promise<Response> =>
    job.deps.fetch(source.url, {
      headers: withKey && authorization !== undefined ? { ...headers, authorization } : headers,
      redirect: 'follow',
      ...(signal === undefined ? {} : { signal }),
    });
  const response = await send(true);
  if (authorization === undefined || response.status !== 401 || response.redirected) {
    return { response, key: { sent: authorization !== undefined } };
  }
  const refused = sourceReasonOf(response);
  await response.body?.cancel().catch(() => undefined);
  return { response: await send(false), key: { sent: true, refused } };
};

/**
 * One request to the pinned URL (so a redirect is resolved anew every time), its body into the
 * `.part`. Returns when all bytes are there; throws `Transient` when the stream stops short.
 */
export const transfer = async (job: Job): Promise<void> => {
  const { source, state } = job;
  const have = state.length;
  const headers: Record<string, string> = { ...job.deps.headers, 'accept-encoding': 'identity' };
  if (have > 0) {
    headers.range = `bytes=${String(have)}-`;
  }
  const { response, key } = await ask(job, headers);
  const mode = await classify(job, response, have, key);
  if (mode === 'restart') {
    await discardPart(job);
  }
  const reader = response.body?.getReader() as BodyReader | undefined;
  if (reader === undefined) {
    throw new Transient('network', 'The server sent no body');
  }
  // bytes are appended only to bytes the hash has seen: a `.part` the hash knows nothing of (a restart, or a stat that
  // could not tell) is replaced, never extended
  const handle = await open(job.part, state.length === 0 ? 'w' : 'a').catch((error: unknown) => {
    throw failure('INTERNAL', `Could not open ${job.part}: ${messageOf(error)}`, {
      reason: 'io',
      cause: error,
      details: { code: codeOf(error) },
    });
  });
  try {
    await pump(job, reader, handle);
  } finally {
    await reader.cancel().catch(() => undefined);
    await handle.close().catch(() => undefined);
  }
  if (state.length < source.bytes) {
    throw new Transient('network', 'The connection ended before the file was complete');
  }
};
