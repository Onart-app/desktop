import { crc32 } from 'node:zlib';

import { AppError } from '@onart/contracts';

import type { GeneratedFrame } from '@onart/contracts';

/** The iTXt keyword our metadata lives under. */
const ONART_KEYWORD = 'onart';

const PNG_SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const encoder = new TextEncoder();
const ascii = new TextDecoder('latin1');

/**
 * What a saved PNG tells about how it was made: the `onart` iTXt chunk's JSON.
 */
export const onartMetadata = (frame: GeneratedFrame): Record<string, unknown> => ({
  frameId: frame.id,
  prompt: frame.prompt,
  ...(frame.style === undefined ? {} : { style: frame.style }),
  negative: frame.negative,
  seed: frame.seed,
  model: frame.model,
  profile: frame.profile,
  steps: frame.steps,
  ...(frame.stepsDone === undefined ? {} : { stepsDone: frame.stepsDone }),
  ...(frame.stepsTotal === undefined ? {} : { stepsTotal: frame.stepsTotal }),
  cfg: frame.cfg,
  width: frame.width,
  height: frame.height,
});

const concat = (parts: readonly Uint8Array[]): Uint8Array => {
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

/** One PNG chunk: length, type, data, CRC over type and data. */
const chunk = (type: string, data: Uint8Array): Uint8Array => {
  const body = concat([encoder.encode(type), data]);
  return concat([uint32(data.length), body, uint32(crc32(body))]);
};

/** True when `png` starts with the PNG signature. */
const isPng = (png: Uint8Array): boolean =>
  png.length >= 8 && PNG_SIGNATURE.every((byte, index) => png[index] === byte);

/** The chunks of a PNG after its signature: type, where it starts, and its data. */
function* chunksOf(png: Uint8Array): Generator<{ type: string; offset: number; data: Uint8Array }> {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let offset = 8;
  while (offset + 12 <= png.length) {
    const length = view.getUint32(offset);
    yield {
      type: ascii.decode(png.subarray(offset + 4, offset + 8)),
      offset,
      data: png.subarray(offset + 8, offset + 8 + length),
    };
    offset += 12 + length;
  }
}

/**
 * The PNG with an uncompressed UTF-8 `iTXt` chunk (`keyword`, JSON of `metadata`) inserted
 * right before `IEND`. The input is not changed: the stored file's sha256 is a ref's identity.
 * @throws {AppError} `INTERNAL` when `png` is not a PNG that ends with `IEND`.
 */
export const embedOnartChunk = (png: Uint8Array, metadata: Record<string, unknown>): Uint8Array => {
  const broken = (why: string): AppError =>
    new AppError('INTERNAL', `The stored file is not a valid PNG: ${why}`);
  if (!isPng(png)) {
    throw broken('bad signature');
  }
  for (const { type, offset } of chunksOf(png)) {
    if (type === 'IEND') {
      // keyword, NUL, compression flag 0, method 0, empty language tag, empty translated keyword
      const text = concat([
        encoder.encode(`${ONART_KEYWORD}\0\0\0\0\0`),
        encoder.encode(JSON.stringify(metadata)),
      ]);
      return concat([png.subarray(0, offset), chunk('iTXt', text), png.subarray(offset)]);
    }
  }
  throw broken('no IEND chunk');
};

/** The keyword and text of an uncompressed `iTXt` chunk (the text follows its flags, language tag and translated keyword); `undefined` otherwise. */
const itxtOf = (data: Uint8Array): { keyword: string; text: string } | undefined => {
  const nul = data.indexOf(0);
  if (nul < 0 || data[nul + 1] !== 0) {
    return undefined;
  }
  const language = data.indexOf(0, nul + 3);
  const translated = language < 0 ? -1 : data.indexOf(0, language + 1);
  return translated < 0
    ? undefined
    : {
        keyword: ascii.decode(data.subarray(0, nul)),
        text: new TextDecoder().decode(data.subarray(translated + 1)),
      };
};

/** The JSON object a chunk's text holds; `undefined` for text that is not one (such a chunk tells nothing). */
const recordOf = (text: string): Record<string, unknown> | undefined => {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined; // not JSON: nothing of ours
  }
};

/** Whether a record has the structure of the generation parameters an export writes, whatever keyword its chunk carries. */
const hasParameterShape = (record: Record<string, unknown>): boolean =>
  typeof record.frameId === 'string' &&
  typeof record.prompt === 'string' &&
  typeof record.seed === 'number';

/**
 * The record an exported PNG carries: the JSON of its `onart` iTXt chunk or, for a file an older build exported under another
 * keyword, of the first uncompressed iTXt chunk whose JSON has the parameters' structure (`frameId`, `prompt`, `seed`);
 * `undefined` for a file with neither.
 */
export const readOnartChunk = (png: Uint8Array): Record<string, unknown> | undefined => {
  if (!isPng(png)) {
    return undefined;
  }
  for (const { type, data } of chunksOf(png)) {
    const chunkText = type === 'iTXt' ? itxtOf(data) : undefined;
    const record = chunkText === undefined ? undefined : recordOf(chunkText.text);
    if (
      record !== undefined &&
      (chunkText?.keyword === ONART_KEYWORD || hasParameterShape(record))
    ) {
      return record;
    }
  }
  return undefined;
};
