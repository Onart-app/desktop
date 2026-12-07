/**
 * The bytes of a safetensors file with this JSON header and a few bytes of tensor data: the u64
 * little-endian header length, the header, the data. Enough for the catalog, which reads only the
 * header; never a real model.
 */
export const safetensorsBytes = (header: unknown, data = 'TENSOR-DATA'): Buffer => {
  const json = Buffer.from(JSON.stringify(header));
  const length = Buffer.alloc(8);
  length.writeBigUInt64LE(BigInt(json.length));
  return Buffer.concat([length, json, Buffer.from(data)]);
};
