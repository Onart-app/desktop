import { crc32, inflateSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { encodePng } from './png.ts';

/** Splits a PNG into its chunks, checking each CRC. */
const chunks = (png: Buffer): { type: string; data: Buffer }[] => {
  const found: { type: string; data: Buffer }[] = [];
  let at = 8;
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const data = png.subarray(at + 8, at + 8 + length);
    expect(png.readUInt32BE(at + 8 + length)).toBe(crc32(png.subarray(at + 4, at + 8 + length)));
    found.push({ type, data });
    at += 12 + length;
  }
  return found;
};

describe('encodePng', () => {
  it('writes a valid RGBA PNG whose rows inflate back to the pixels', () => {
    const pixels = Uint8Array.from({ length: 3 * 2 * 4 }, (_, index) => index * 10);
    const png = encodePng(3, 2, pixels);
    expect(png.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    const [ihdr, idat, iend] = chunks(png);
    expect([ihdr?.type, idat?.type, iend?.type]).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(ihdr?.data.readUInt32BE(0)).toBe(3);
    expect(ihdr?.data.readUInt32BE(4)).toBe(2);
    expect([...(ihdr?.data.subarray(8) ?? [])]).toEqual([8, 6, 0, 0, 0]);
    const raw = inflateSync(idat?.data ?? Buffer.alloc(0));
    expect(raw[0]).toBe(0);
    expect([...raw.subarray(1, 13)]).toEqual([...pixels.subarray(0, 12)]);
    expect([...raw.subarray(14)]).toEqual([...pixels.subarray(12)]);
  });

  it('refuses a pixel buffer of the wrong length', () => {
    expect(() => encodePng(2, 2, new Uint8Array(15))).toThrow(RangeError);
  });
});
