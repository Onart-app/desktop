import type { GgufFacts, GgufHeader } from '@onart/contracts';

// The reader of a GGUF header: pure over bytes, so a file on disk and the first 64 KiB of a file
// on Hugging Face are read by the same code. Layout (GGUF v2/v3, little endian): magic `GGUF`, version u32, tensor
// count u64, key-value count u64, then the key-value pairs (key string, value type u32, value). The tokenizer's keys
// come last and are huge, so reading stops at the first `tokenizer.` key.

const MAGIC = 0x46_55_47_47; // "GGUF" read as a little-endian u32
const TOKENIZER_PREFIX = 'tokenizer.';
/** The GGUF versions this reader knows; a higher one is a newer file, not a damaged one. */
const MIN_VERSION = 2;
const MAX_VERSION = 3;
/** More pairs than this is not a model header. */
const MAX_KV_COUNT = 100_000;
/** More tensors than this is not a model's head. */
const MAX_TENSORS = 1_000_000;
/** More dimensions than this is not a tensor's info (ggml's own limit is 4). */
const MAX_DIMS = 8;
/** A key or a string value longer than this is not a header (a guard against a bad length). */
const MAX_STRING_BYTES = 1 << 20;
/** A numeric array longer than this is skipped, not kept (per-layer head counts are as long as the layer count). */
const MAX_KEPT_ARRAY = 4096;

/** The value types of a GGUF pair. */
const TYPE = {
  uint8: 0,
  int8: 1,
  uint16: 2,
  int16: 3,
  uint32: 4,
  int32: 5,
  float32: 6,
  bool: 7,
  string: 8,
  array: 9,
  uint64: 10,
  int64: 11,
  float64: 12,
} as const;

/** The byte size of a fixed-size value type, or `undefined` for a string or an array. */
const FIXED_SIZE: Readonly<Record<number, number>> = {
  [TYPE.uint8]: 1,
  [TYPE.int8]: 1,
  [TYPE.uint16]: 2,
  [TYPE.int16]: 2,
  [TYPE.uint32]: 4,
  [TYPE.int32]: 4,
  [TYPE.float32]: 4,
  [TYPE.bool]: 1,
  [TYPE.uint64]: 8,
  [TYPE.int64]: 8,
  [TYPE.float64]: 8,
};

/** How to read a fixed-size value type at an offset (little endian). */
const SCALARS: Readonly<Record<number, (view: DataView, at: number) => number | boolean>> = {
  [TYPE.uint8]: (view, at) => view.getUint8(at),
  [TYPE.int8]: (view, at) => view.getInt8(at),
  [TYPE.uint16]: (view, at) => view.getUint16(at, true),
  [TYPE.int16]: (view, at) => view.getInt16(at, true),
  [TYPE.uint32]: (view, at) => view.getUint32(at, true),
  [TYPE.int32]: (view, at) => view.getInt32(at, true),
  [TYPE.float32]: (view, at) => view.getFloat32(at, true),
  [TYPE.bool]: (view, at) => view.getUint8(at) !== 0,
  [TYPE.uint64]: (view, at) => Number(view.getBigUint64(at, true)),
  [TYPE.int64]: (view, at) => Number(view.getBigInt64(at, true)),
  [TYPE.float64]: (view, at) => view.getFloat64(at, true),
};

type Value = number | boolean | string | readonly number[];

/** Thrown inside the reader when the bytes end before a value does; never leaves this file. */
class Truncated extends Error {}
/** Thrown inside the reader when the bytes cannot be a GGUF header; never leaves this file. */
class Malformed extends Error {}

/** A cursor over the bytes with bounds checks. */
class Cursor {
  readonly bytes: Uint8Array;
  readonly #view: DataView;
  #at = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get position(): number {
    return this.#at;
  }

  #take(count: number): number {
    if (this.#at + count > this.bytes.byteLength) {
      throw new Truncated();
    }
    const start = this.#at;
    this.#at += count;
    return start;
  }

  skip(count: number): void {
    this.#take(count);
  }

  u32(): number {
    return this.#view.getUint32(this.#take(4), true);
  }

  /** A u64 as a number; a value beyond 2^53 cannot be a count or a length in a header. */
  u64(): number {
    const value = this.#view.getBigUint64(this.#take(8), true);
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Malformed();
    }
    return Number(value);
  }

  string(): string {
    const length = this.u64();
    if (length > MAX_STRING_BYTES) {
      throw new Malformed();
    }
    const start = this.#take(length);
    return new TextDecoder().decode(this.bytes.subarray(start, start + length));
  }

  /** A fixed-size scalar of `type` as a number or boolean. */
  scalar(type: number): number | boolean {
    const read = SCALARS[type];
    if (read === undefined) {
      throw new Malformed();
    }
    return read(this.#view, this.#take(FIXED_SIZE[type] ?? 0));
  }
}

/** Skips `length` strings. */
const skipStrings = (cursor: Cursor, length: number): void => {
  for (let index = 0; index < length; index += 1) {
    cursor.string();
  }
};

/** Reads `length` numeric elements of `elementType` into a list. */
const readNumbers = (cursor: Cursor, elementType: number, length: number): number[] => {
  const items: number[] = [];
  for (let index = 0; index < length; index += 1) {
    items.push(Number(cursor.scalar(elementType)));
  }
  return items;
};

/** Reads an array: kept only when its elements are numbers and it is short; any other is skipped. */
const readArray = (cursor: Cursor): Value | undefined => {
  const elementType = cursor.u32();
  const length = cursor.u64();
  const size = FIXED_SIZE[elementType];
  if (size === undefined) {
    if (elementType !== TYPE.string) {
      throw new Malformed();
    }
    skipStrings(cursor, length);
    return undefined;
  }
  if (length <= MAX_KEPT_ARRAY && elementType !== TYPE.bool) {
    return readNumbers(cursor, elementType, length);
  }
  cursor.skip(size * length);
  return undefined;
};

/** Reads the value of `type`; an array is kept only when its elements are numbers and it is short. */
const readValue = (cursor: Cursor, type: number): Value | undefined => {
  if (type === TYPE.string) {
    return cursor.string();
  }
  if (type === TYPE.array) {
    return readArray(cursor);
  }
  if (FIXED_SIZE[type] === undefined) {
    throw new Malformed();
  }
  return cursor.scalar(type);
};

/**
 * Reads pairs until the tokenizer's keys (unless `stopAtTokenizer` is off: the tensor infos lie after the pairs, so their reader goes
 * on), the end of the pairs, or the end of the bytes (which throws `Truncated`).
 */
const readPairs = (cursor: Cursor, count: number, stopAtTokenizer = true): Map<string, Value> => {
  const pairs = new Map<string, Value>();
  for (let index = 0; index < count; index += 1) {
    const key = cursor.string();
    if (stopAtTokenizer && key.startsWith(TOKENIZER_PREFIX)) {
      break;
    }
    const value = readValue(cursor, cursor.u32());
    if (value !== undefined) {
      pairs.set(key, value);
    }
  }
  return pairs;
};

const text = (value: Value | undefined): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const whole = (value: Value | undefined): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;

const perModelOrLayer = (value: Value | undefined): number | readonly number[] | undefined => {
  if (Array.isArray(value)) {
    return value.every((item) => item >= 0) ? value : undefined;
  }
  return typeof value === 'number' && value >= 0 ? value : undefined;
};

/** The facts the studio uses, from the pairs read; a key the file lacks is left out. */
const factsOf = (pairs: ReadonlyMap<string, Value>): GgufFacts => {
  const architecture = text(pairs.get('general.architecture'));
  const own = (suffix: string): Value | undefined =>
    architecture === undefined ? undefined : pairs.get(`${architecture}.${suffix}`);
  const facts: Record<string, unknown> & { projector?: unknown } = {
    architecture,
    name: text(pairs.get('general.name')),
    sizeLabel: text(pairs.get('general.size_label')),
    license: text(pairs.get('general.license')),
    fileType: whole(pairs.get('general.file_type')),
    blockCount: whole(own('block_count')),
    contextLength: whole(own('context_length')),
    embeddingLength: whole(own('embedding_length')),
    headCount: perModelOrLayer(own('attention.head_count')),
    headCountKv: perModelOrLayer(own('attention.head_count_kv')),
    keyLength: whole(own('attention.key_length')),
    valueLength: whole(own('attention.value_length')),
    fullAttentionInterval: whole(own('full_attention_interval')),
    slidingWindow: whole(own('attention.sliding_window')),
    poolingType: whole(own('pooling_type')),
  };
  const hasVision = pairs.get('clip.has_vision_encoder');
  const projectorType = text(pairs.get('clip.projector_type'));
  if (typeof hasVision === 'boolean' || projectorType !== undefined) {
    facts.projector = {
      ...(typeof hasVision === 'boolean' ? { hasVisionEncoder: hasVision } : {}),
      ...(projectorType === undefined ? {} : { type: projectorType }),
    };
  }
  return Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== undefined));
};

/**
 * Reads the head of a GGUF file. Returns the facts the studio uses (architecture, names, the block
 * count and context length, the attention shape for the memory estimate, and a projector's `clip.*` keys) once the
 * pairs before the tokenizer's keys are read. `{ complete: false }` when the bytes end first: read more and call again
 * (64 KiB, then 256 KiB, is enough for every model of the shortlist). `{ newerVersion: true }` for a version above 3: the
 * layout may have changed, so nothing more is read. `{ broken: true }` for a bad magic, a version below 2, or lengths
 * no header has: the «пошкоджено» fact, and how an installed file is checked without loading it on the GPU.
 */
export function readGgufHeader(bytes: Uint8Array): GgufHeader {
  return readHead(bytes, (cursor, { pairCount }) => ({
    complete: true,
    facts: factsOf(readPairs(cursor, pairCount)),
  }));
}

/** What a GGUF's head gave when it is no whole read: the same four answers as {@link readGgufHeader} less the whole one. */
type GgufStop = Exclude<GgufHeader, { complete: true }>;

/** The counts a GGUF's head opens with. */
interface HeadCounts {
  readonly tensorCount: number;
  readonly pairCount: number;
}

/**
 * Opens a GGUF's head (magic, version, the two counts) and hands the cursor to `read`, which goes on; every way the bytes can fail
 * becomes the answer of {@link readGgufHeader}.
 */
function readHead<T>(
  bytes: Uint8Array,
  read: (cursor: Cursor, counts: HeadCounts) => T,
): T | GgufStop {
  try {
    const cursor = new Cursor(bytes);
    if (cursor.u32() !== MAGIC) {
      return { broken: true };
    }
    const version = cursor.u32();
    if (version > MAX_VERSION) {
      return { newerVersion: true };
    }
    if (version < MIN_VERSION) {
      return { broken: true };
    }
    const tensorCount = cursor.u64();
    const pairCount = cursor.u64();
    if (pairCount > MAX_KV_COUNT || tensorCount > MAX_TENSORS) {
      return { broken: true };
    }
    return read(cursor, { tensorCount, pairCount });
  } catch (error) {
    if (error instanceof Truncated) {
      // too few bytes to even tell the magic: a short file is not a GGUF; a long one just needs more bytes
      return bytes.byteLength < 4 ? { broken: true } : { complete: false };
    }
    if (error instanceof Malformed) {
      return { broken: true };
    }
    throw error;
  }
}

/** One tensor's info as a GGUF's head lists it: its name and its dimensions in the order a safetensors header gives (torch's, the reverse of ggml's). */
export interface GgufTensor {
  readonly key: string;
  readonly shape: readonly number[];
}

/** What reading a GGUF's tensor infos gave: the tensors (and the file's architecture), or why not (as {@link readGgufHeader}'s answers). */
export type GgufTensors =
  | {
      readonly complete: true;
      readonly architecture?: string;
      readonly tensors: readonly GgufTensor[];
    }
  | GgufStop;

/**
 * Reads the head of a GGUF file down to its tensor infos (a few KB to 262 KB for a diffusion model, no weight): every tensor's name and
 * shape, the dimensions turned to the order a safetensors header gives them, so the one signature reader tells the family of a quant
 * as it does of the original. The same cursor and the same answers as {@link readGgufHeader}: `{ complete: false }` says read more.
 */
export function readGgufTensors(bytes: Uint8Array): GgufTensors {
  return readHead(bytes, (cursor, { tensorCount, pairCount }) => {
    const architecture = text(readPairs(cursor, pairCount, false).get('general.architecture'));
    const tensors: GgufTensor[] = [];
    for (let index = 0; index < tensorCount; index += 1) {
      const key = cursor.string();
      const dims = cursor.u32();
      if (dims > MAX_DIMS) {
        throw new Malformed();
      }
      const shape: number[] = [];
      for (let at = 0; at < dims; at += 1) {
        shape.push(cursor.u64());
      }
      cursor.u32(); // the quant type
      cursor.u64(); // the offset in the data section
      tensors.push({ key, shape: shape.toReversed() });
    }
    return {
      complete: true as const,
      ...(architecture === undefined ? {} : { architecture }),
      tensors,
    };
  });
}
