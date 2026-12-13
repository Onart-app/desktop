/** The PNG file signature. */
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

/** The most bytes one stored (uncompressed) deflate block holds. */
const STORED_MAX = 0xffff;

/** The modulus of the Adler-32 sums. */
const ADLER_MOD = 65521;

/** The CRC-32 of every byte value (the polynomial PNG uses). */
const CRC_TABLE: readonly number[] = Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let low = 1;
  let high = 0;
  for (const byte of bytes) {
    low = (low + byte) % ADLER_MOD;
    high = (high + low) % ADLER_MOD;
  }
  return ((high << 16) | low) >>> 0;
}

/** A 32-bit number as four bytes, the most significant first. */
const word = (value: number): Uint8Array =>
  Uint8Array.of((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);

/** The parts joined in order. */
function joined(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** One PNG chunk: its length, its name and data, and the CRC of the name and data. */
function chunk(name: string, data: Uint8Array): Uint8Array {
  const body = joined([Uint8Array.from(name, (letter) => letter.charCodeAt(0)), data]);
  return joined([word(data.length), body, word(crc32(body))]);
}

/** `raw` as a zlib stream of stored blocks (no compression: the picture is one value, and a 1-bit file is small). */
function stored(raw: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(raw.length / STORED_MAX));
  const parts: Uint8Array[] = [Uint8Array.of(0x78, 0x01)];
  for (let block = 0; block < blocks; block += 1) {
    const part = raw.subarray(block * STORED_MAX, (block + 1) * STORED_MAX);
    const length = part.length;
    parts.push(
      Uint8Array.of(
        block === blocks - 1 ? 1 : 0,
        length & 0xff,
        length >>> 8,
        ~length & 0xff,
        (~length >>> 8) & 0xff,
      ),
      part,
    );
  }
  parts.push(word(adler32(raw)));
  return joined(parts);
}

/**
 * A mask file that covers the whole of a `width` × `height` frame with detail areas: a 1-bit PNG whose one colour is green, the detail
 * channel's (`AREA_CHANNELS.detail`), so the studio reads one detail area the size of the frame and no edit or remove area. The studio
 * makes it per request; it is never one of a person's pictures.
 */
export function wholeFrameMask(width: number, height: number): Uint8Array<ArrayBuffer> {
  const header = joined([word(width), word(height), Uint8Array.of(1, 3, 0, 0, 0)]);
  const rowBytes = 1 + Math.ceil(width / 8);
  return joined([
    Uint8Array.from(SIGNATURE),
    chunk('IHDR', header),
    chunk('PLTE', Uint8Array.of(0, 255, 0)),
    chunk('IDAT', stored(new Uint8Array(rowBytes * height))),
    chunk('IEND', new Uint8Array(0)),
  ]);
}
