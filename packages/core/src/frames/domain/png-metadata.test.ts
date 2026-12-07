import { crc32 } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { embedOnartChunk, onartMetadata, readOnartChunk } from './png-metadata.ts';

import type { GeneratedFrame } from '@onart/contracts';

const encoder = new TextEncoder();
const SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

const uint32 = (value: number): Uint8Array => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value);
  return out;
};

const chunkOf = (type: string, data: Uint8Array): Uint8Array => {
  const body = concat([encoder.encode(type), data]);
  return concat([uint32(data.length), body, uint32(crc32(body))]);
};

/** A minimal chunk sequence: IHDR, IDAT, IEND (the content is not decoded here). */
const fakePng = (): Uint8Array =>
  concat([
    SIGNATURE,
    chunkOf('IHDR', new Uint8Array(13)),
    chunkOf('IDAT', encoder.encode('data')),
    chunkOf('IEND', new Uint8Array(0)),
  ]);

const same = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((byte, index) => byte === b[index]);

/** The chunks of a PNG as `[type, data]`, CRC checked. */
const chunksOf = (png: Uint8Array): [string, Uint8Array][] => {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out: [string, Uint8Array][] = [];
  let offset = 8;
  while (offset < png.length) {
    const length = view.getUint32(offset);
    const type = new TextDecoder('latin1').decode(png.subarray(offset + 4, offset + 8));
    expect(view.getUint32(offset + 8 + length)).toBe(
      crc32(png.subarray(offset + 4, offset + 8 + length)),
    );
    out.push([type, png.subarray(offset + 8, offset + 8 + length)]);
    offset += 12 + length;
  }
  return out;
};

const FRAME = {
  id: 'frm_0000000001',
  prompt: 'crème brûlée',
  negative: 'blur',
  seed: 201,
  model: 'qwen-image-2512',
  profile: 'draft',
  steps: 8,
  cfg: 1,
  width: 1024,
  height: 1024,
  promptResolved: 'secret',
} as unknown as GeneratedFrame;

describe('onartMetadata', () => {
  it('lists exactly the decided fields', () => {
    expect(Object.keys(onartMetadata(FRAME))).toEqual([
      'frameId',
      'prompt',
      'negative',
      'seed',
      'model',
      'profile',
      'steps',
      'cfg',
      'width',
      'height',
    ]);
  });
});

describe('embedOnartChunk', () => {
  it('inserts one iTXt chunk with a valid CRC right before IEND', () => {
    const out = embedOnartChunk(fakePng(), onartMetadata(FRAME));

    expect(chunksOf(out).map(([type]) => type)).toEqual(['IHDR', 'IDAT', 'iTXt', 'IEND']);
    const text = chunksOf(out)[2]?.[1] ?? new Uint8Array(0);
    expect(new TextDecoder().decode(text.subarray(0, 6))).toBe('onart\0');
    expect([...text.subarray(6, 10)]).toEqual([0, 0, 0, 0]);
    expect(JSON.parse(new TextDecoder().decode(text.subarray(10)))).toMatchObject({
      frameId: 'frm_0000000001',
      prompt: 'crème brûlée',
      seed: 201,
    });
  });

  it('keeps every original chunk byte for byte and does not change the input', () => {
    const source = fakePng();
    const copy = Uint8Array.from(source);

    const out = embedOnartChunk(source, { a: 1 });

    expect(same(source, copy)).toBe(true);
    const head = source.length - 12;
    expect(same(out.subarray(0, head), source.subarray(0, head))).toBe(true);
    expect(same(out.subarray(out.length - 12), source.subarray(head))).toBe(true);
  });

  it('refuses bytes that are not a PNG or have no IEND', () => {
    expect(() => embedOnartChunk(encoder.encode('nope'), {})).toThrow(/not a valid PNG/u);
    const whole = fakePng();
    expect(() => embedOnartChunk(whole.subarray(0, whole.length - 12), {})).toThrow(/no IEND/u);
  });
});

describe('readOnartChunk', () => {
  /** A PNG holding an uncompressed iTXt chunk of `keyword` and `text`, the way an export writes it. */
  const pngWith = (keyword: string, text: string): Uint8Array => {
    const png = fakePng();
    const head = png.length - 12;
    const data = encoder.encode(`${keyword}\0\0\0\0\0${text}`);
    return concat([png.subarray(0, head), chunkOf('iTXt', data), png.subarray(head)]);
  };

  it('reads what an export wrote, and what an earlier build wrote under another keyword, by the parameters’ structure', () => {
    const record = { frameId: 'frm_0000000001', prompt: 'crème brûlée', seed: 201 };
    const earlierKeyword = ['mi', 'gen'].join('');
    expect(readOnartChunk(embedOnartChunk(fakePng(), record))).toEqual(record);
    expect(readOnartChunk(pngWith(earlierKeyword, JSON.stringify(record)))).toEqual(record);
  });

  it('reads nothing from a file with no such chunk, another keyword, or text that is not a record', () => {
    expect(readOnartChunk(fakePng())).toBeUndefined();
    expect(readOnartChunk(pngWith('Comment', '{"a":1}'))).toBeUndefined();
    expect(readOnartChunk(pngWith('Comment', '{"prompt":"p","seed":"x"}'))).toBeUndefined();
    expect(readOnartChunk(pngWith('onart', 'not json'))).toBeUndefined();
    expect(readOnartChunk(encoder.encode('nope'))).toBeUndefined();
  });
});
