/** An unmasked server frame (RFC 6455 §5.2): `0x81` text, `0x82` binary. */
export const frameOf = (first: number, payload: Buffer): Buffer => {
  const length = payload.length;
  if (length < 126) {
    return Buffer.concat([Buffer.from([first, length]), payload]);
  }
  if (length < 0x10000) {
    const head = Buffer.from([first, 126, 0, 0]);
    head.writeUInt16BE(length, 2);
    return Buffer.concat([head, payload]);
  }
  const head = Buffer.alloc(10);
  head.set([first, 127]);
  head.writeBigUInt64BE(BigInt(length), 2);
  return Buffer.concat([head, payload]);
};

/** A text frame carrying `text`. */
export const textFrame = (text: string): Buffer => frameOf(0x81, Buffer.from(text, 'utf8'));
