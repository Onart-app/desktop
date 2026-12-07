/** How many hex characters of the hash the key keeps. */
const KEY_LENGTH = 12;

/** The first `count` primes. */
const primes = (count: number): number[] => {
  const found: number[] = [];
  for (let n = 2; found.length < count; n += 1) {
    if (found.every((prime) => n % prime !== 0)) found.push(n);
  }
  return found;
};

/** The first 32 bits of the fractional part of `root`. */
const fraction32 = (root: number): number => Math.floor((root % 1) * 2 ** 32);

/** SHA-256's round constants: the cube roots of the first 64 primes. */
const ROUND = Uint32Array.from(primes(64).map((prime) => fraction32(Math.cbrt(prime))));

/** SHA-256's first state: the square roots of the first eight primes. */
const START = Uint32Array.from(primes(8).map((prime) => fraction32(Math.sqrt(prime))));

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

/** The padded message: the bytes, a one bit, zeros, and the length in bits as 64 bits, to whole 64-byte blocks. */
const padded = (text: string): DataView => {
  const bytes = new TextEncoder().encode(text);
  const blocks = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  blocks.set(bytes);
  blocks[bytes.length] = 0x80;
  const view = new DataView(blocks.buffer);
  view.setUint32(blocks.length - 8, Math.floor((bytes.length * 8) / 2 ** 32));
  view.setUint32(blocks.length - 4, (bytes.length * 8) >>> 0);
  return view;
};

/** One block's 64 words: the block's 16, then each of the rest mixed from earlier ones. */
const schedule = (view: DataView, offset: number): Uint32Array => {
  const w = new Uint32Array(64);
  for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4);
  for (let i = 16; i < 64; i += 1) {
    const a = w[i - 15] ?? 0;
    const b = w[i - 2] ?? 0;
    const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
    const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
    w[i] = (w[i - 16] ?? 0) + s0 + (w[i - 7] ?? 0) + s1;
  }
  return w;
};

/** The state after one block. */
const compress = (state: Uint32Array, w: Uint32Array): Uint32Array => {
  let [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0] = state;
  for (let i = 0; i < 64; i += 1) {
    const t1 =
      h +
      (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) +
      ((e & f) ^ (~e & g)) +
      (ROUND[i] ?? 0) +
      (w[i] ?? 0);
    const t2 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c));
    [h, g, f, e, d, c, b, a] = [g, f, e, d + t1, c, b, a, t1 + t2];
  }
  return Uint32Array.from([a, b, c, d, e, f, g, h].map((x, i) => x + (state[i] ?? 0)));
};

/** The SHA-256 of `text` (UTF-8) as 64 lower-case hex characters. */
const sha256Hex = (text: string): string => {
  const view = padded(text);
  let state: Uint32Array = START;
  for (let offset = 0; offset < view.byteLength; offset += 64) {
    state = compress(state, schedule(view, offset));
  }
  return Array.from(state, (word) => word.toString(16).padStart(8, '0')).join('');
};

/**
 * The short key of a data folder, as `/health` reports it: a hash of the folder's absolute, resolved path in lower case (Windows
 * paths are case-insensitive), so two spellings of one folder give one key and two folders give two. The caller resolves the path
 * (the launcher and the shell each do, by their own `path.resolve`); this file is free of Node so that it can live with the
 * contract. The launcher joins a studio only when the keys are equal: another key is another copy of Onart.
 */
export const dataKeyOfPath = (resolvedPath: string): string =>
  sha256Hex(resolvedPath.toLowerCase()).slice(0, KEY_LENGTH);
