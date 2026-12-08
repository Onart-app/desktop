/**
 * The public indexes the file lists are written from, over node:https: PyPI's JSON API, an index's simple page, a file's size from
 * a one-byte range read, and a file's whole bytes for its sha256. Development time only: an install never asks these.
 */
import { createHash } from 'node:crypto';

import { normalizedName } from '../../packages/infra/src/engine/install/wheel-list.ts';
import { nodeFetch } from '../../packages/infra/src/models/node-fetch.ts';

import type { HashOf, IndexFile, PackageIndex } from './wheel-lists.ts';

const PYPI = 'https://pypi.org/pypi';

/** The answer of `url`, or undefined when the server says it has none (a 404). */
const get = async (
  url: string,
  headers: Record<string, string> = {},
): Promise<Response | undefined> => {
  const response = await nodeFetch(url, { headers });
  if (response.status === 404) {
    await response.body?.cancel();
    return undefined;
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`${url} answered ${String(response.status)}`);
  }
  return response;
};

interface PypiFile {
  readonly filename: string;
  readonly url: string;
  readonly size: number;
  readonly digests: { readonly sha256: string };
  readonly packagetype: string;
}

const pypi = async (name: string, version: string): Promise<readonly IndexFile[]> => {
  const answer = await get(
    `${PYPI}/${encodeURIComponent(name)}/${encodeURIComponent(version)}/json`,
  );
  if (answer === undefined) return [];
  const body = (await answer.json()) as { readonly urls: readonly PypiFile[] };
  return body.urls
    .filter((one) => one.packagetype === 'bdist_wheel' || one.packagetype === 'sdist')
    .map((one) => ({
      file: one.filename,
      url: one.url,
      sha256: one.digests.sha256,
      size: one.size,
    }));
};

const ANCHOR = /<a\s[^>]*href="([^"]+)"[^>]*>/gi;

/** The files of a simple page: each link's file name, URL (the page's base for a relative one) and the sha256 of its fragment. */
const simple = async (index: string, name: string): Promise<readonly IndexFile[]> => {
  const page = `${index.replace(/\/$/, '')}/${normalizedName(name)}/`;
  const answer = await get(page, { accept: 'text/html' });
  if (answer === undefined) return [];
  const files: IndexFile[] = [];
  for (const [, href = ''] of (await answer.text()).matchAll(ANCHOR)) {
    const link = new URL(href.replaceAll('&#43;', '+'), page);
    const sha256 = /^sha256=([0-9a-f]{64})$/.exec(link.hash.slice(1))?.[1];
    link.hash = '';
    const file = decodeURIComponent(link.pathname.split('/').at(-1) ?? '');
    files.push({ file, url: link.href, ...(sha256 === undefined ? {} : { sha256 }) });
  }
  return files;
};

/** The size of a file from a read of its first byte: `Content-Range: bytes 0-0/<size>`. */
const sizeOf = async (url: string): Promise<number> => {
  const answer = await get(url, { range: 'bytes=0-0' });
  await answer?.body?.cancel();
  const size = /\/(\d+)$/.exec(answer?.headers.get('content-range') ?? '')?.[1];
  if (size === undefined) throw new Error(`${url} states no size`);
  return Number(size);
};

/** The real indexes. */
export const publicIndexes: PackageIndex = { pypi, simple, sizeOf };

/** Reads `url` whole and hashes it. */
export const hashOfUrl: HashOf = async (url) => {
  const answer = await get(url);
  const hash = createHash('sha256');
  let size = 0;
  const reader = answer?.body?.getReader() as ReadableStreamDefaultReader<Uint8Array> | undefined;
  for (let part = await reader?.read(); part?.done === false; part = await reader?.read()) {
    hash.update(part.value);
    size += part.value.byteLength;
  }
  return { sha256: hash.digest('hex'), size };
};
