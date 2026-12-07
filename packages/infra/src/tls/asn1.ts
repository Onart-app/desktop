// The few pieces of ASN.1 DER an X.509 certificate is made of (RFC 5280). `node:crypto` parses and signs but builds no
// certificate, so this is the writer: small, with no dependency. `certificates.test.ts` reads every certificate back with
// Node's own `X509Certificate`, which is the check that the bytes are right.

/** The universal tags used below. */
const TAG = {
  boolean: 0x01,
  integer: 0x02,
  bitString: 0x03,
  octetString: 0x04,
  oid: 0x06,
  utf8String: 0x0c,
  utcTime: 0x17,
  generalizedTime: 0x18,
  sequence: 0x30,
  set: 0x31,
} as const;

/** The length octets of a DER value: short form under 128, else the count of length bytes, then the length. */
const lengthOf = (size: number): Buffer => {
  if (size < 0x80) {
    return Buffer.from([size]);
  }
  const bytes: number[] = [];
  for (let rest = size; rest > 0; rest = Math.floor(rest / 256)) {
    bytes.unshift(rest % 256);
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
};

/** One DER element: `tag`, its length, then `body`. */
const element = (tag: number, ...body: readonly Buffer[]): Buffer => {
  const content = Buffer.concat(body);
  return Buffer.concat([Buffer.from([tag]), lengthOf(content.length), content]);
};

/** A SEQUENCE of `parts`. */
export const sequence = (...parts: readonly Buffer[]): Buffer => element(TAG.sequence, ...parts);

/** A SET of `parts` (one element, as a name's attribute holds). */
export const set = (...parts: readonly Buffer[]): Buffer => element(TAG.set, ...parts);

/** An explicit context tag `[n]` around `parts` (constructed). */
export const explicit = (n: number, ...parts: readonly Buffer[]): Buffer =>
  element(0xa0 | n, ...parts);

/** An implicit context tag `[n]` carrying raw `bytes` (primitive: a name's dNSName, iPAddress, a key identifier). */
export const implicit = (n: number, bytes: Buffer): Buffer => element(0x80 | n, bytes);

/** A BOOLEAN. */
export const boolean = (value: boolean): Buffer =>
  element(TAG.boolean, Buffer.from([value ? 0xff : 0x00]));

/** A small non-negative INTEGER. */
export const smallInteger = (value: number): Buffer => element(TAG.integer, Buffer.from([value]));

/** A positive INTEGER from big-endian `bytes` (a serial number): a zero byte goes in front when the top bit is set. */
export const positiveInteger = (bytes: Buffer): Buffer =>
  element(TAG.integer, (bytes[0] ?? 0) >= 0x80 ? Buffer.from([0]) : Buffer.alloc(0), bytes);

/** An OBJECT IDENTIFIER from its dotted form. */
export const oid = (dotted: string): Buffer => {
  const arcs = dotted.split('.').map(Number);
  const [first = 0, second = 0, ...rest] = arcs;
  const body = [first * 40 + second, ...rest].flatMap((arc) => {
    const groups = [arc & 0x7f];
    for (let n = Math.floor(arc / 128); n > 0; n = Math.floor(n / 128)) {
      groups.unshift((n & 0x7f) | 0x80);
    }
    return groups;
  });
  return element(TAG.oid, Buffer.from(body));
};

/** A UTF8String. */
export const utf8 = (text: string): Buffer => element(TAG.utf8String, Buffer.from(text, 'utf8'));

/** An OCTET STRING. */
export const octets = (bytes: Buffer): Buffer => element(TAG.octetString, bytes);

/** A BIT STRING of whole `bytes`, with `unused` bits of the last one not part of the value. */
export const bits = (bytes: Buffer, unused = 0): Buffer =>
  element(TAG.bitString, Buffer.from([unused]), bytes);

const two = (n: number): string => String(n).padStart(2, '0');

/** A time as X.509 writes it: UTCTime up to 2049, GeneralizedTime from 2050. */
export const time = (at: Date): Buffer => {
  const year = at.getUTCFullYear();
  const rest = `${two(at.getUTCMonth() + 1)}${two(at.getUTCDate())}${two(at.getUTCHours())}${two(at.getUTCMinutes())}${two(at.getUTCSeconds())}Z`;
  return year < 2050
    ? element(TAG.utcTime, Buffer.from(`${two(year % 100)}${rest}`, 'ascii'))
    : element(TAG.generalizedTime, Buffer.from(`${String(year)}${rest}`, 'ascii'));
};
