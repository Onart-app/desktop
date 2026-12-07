import { crc32, deflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Bytes per pixel of 8-bit RGBA. */
const RGBA = 4;

const chunk = (type: string, data: Buffer): Buffer => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
};

/** The PNG file of `raw`: the filtered scanlines (filter byte 0, then `width * 4` bytes, per row). */
const assemble = (width: number, height: number, raw: Buffer, level: number): Buffer => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8); // depth 8, colour type 6 (RGBA), deflate, filter, no interlace
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

/**
 * Encodes 8-bit RGBA pixels (row-major, `width * height * 4` bytes) as a PNG: IHDR, one
 * IDAT (filter 0 on every row, deflate over node:zlib), IEND. Deterministic: the same
 * pixels always give the same bytes.
 */
export const encodePng = (
  width: number,
  height: number,
  rgba: Uint8Array | Uint8ClampedArray,
): Buffer => {
  if (rgba.length !== width * height * RGBA) {
    throw new RangeError(
      `expected ${String(width * height * RGBA)} bytes, got ${String(rgba.length)}`,
    );
  }
  const stride = width * RGBA;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  return assemble(width, height, raw, 6);
};

/** A flat transparent RGBA PNG of the size, quickly made (deflate level 1): the file of a test engine's output. */
export const flatPng = (width: number, height: number): Buffer =>
  assemble(width, height, Buffer.alloc((width * RGBA + 1) * height), 1);
