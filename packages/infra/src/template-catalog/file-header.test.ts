import { describe, expect, it } from 'vitest';

import { makeFileHeaderReader } from './file-header.ts';

/** The bytes of a safetensors file: the length prefix, the JSON header, and some data. */
const safetensors = (header: unknown): Buffer => {
  const json = Buffer.from(JSON.stringify(header));
  const length = Buffer.alloc(8);
  length.writeBigUInt64LE(BigInt(json.length));
  return Buffer.concat([length, json, Buffer.from('DATA')]);
};

/** A fetch that serves `file` by `Range` and counts its calls. */
const rangeFetch = (file: Buffer): { fetch: typeof fetch; calls: () => number } => {
  let calls = 0;
  return {
    calls: () => calls,
    fetch: (_input, init) => {
      calls += 1;
      const range = new Headers(init?.headers).get('range') ?? '';
      const [, from = '0', to = '0'] = /bytes=(\d+)-(\d+)/.exec(range) ?? [];
      return Promise.resolve(
        new Response(new Uint8Array(file.subarray(Number(from), Number(to) + 1)), { status: 206 }),
      );
    },
  };
};

const FILE = { repo: 'acme/vae', revision: 'c'.repeat(40), path: 'vae/x.safetensors' };

describe('makeFileHeaderReader', () => {
  const header = { 'decoder.head.2.weight': { dtype: 'BF16', shape: [4, 96, 3, 3, 3] } };

  it('reads a header by Range and asks once for a file it has read', async () => {
    const served = rangeFetch(safetensors(header));
    const read = makeFileHeaderReader(served.fetch);

    expect(await read({ ...FILE, sha256: 'a'.repeat(64) })).toEqual(header);
    const asked = served.calls();
    expect(await read({ ...FILE, path: 'other.safetensors', sha256: 'a'.repeat(64) })).toEqual(
      header,
    );
    expect(served.calls()).toBe(asked);
  });

  it('keeps nothing of a read that failed', async () => {
    let up = false;
    const served = rangeFetch(safetensors(header));
    const read = makeFileHeaderReader((input, init) =>
      up ? served.fetch(input, init) : Promise.reject(new TypeError('fetch failed')),
    );
    const file = { ...FILE, sha256: 'b'.repeat(64) };

    await expect(read(file)).rejects.toThrow();
    up = true;
    expect(await read(file)).toEqual(header);
  });
});
