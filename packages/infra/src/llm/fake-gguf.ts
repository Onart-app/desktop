/** A key-value value of a fake GGUF file: a number is a uint32, a bigint a uint64, an array of numbers an array of uint32. */
export type FakeGgufValue = number | bigint | string | boolean | readonly number[];

/** One key-value pair, in file order. */
export type FakeGgufEntry = readonly [key: string, value: FakeGgufValue];

/** What a fake GGUF file says about itself; every field is optional and a missing one leaves its key out. */
export interface FakeGgufSpec {
  /** `general.architecture`; `qwen35`. A projector uses `clip`. */
  architecture?: string;
  name?: string;
  sizeLabel?: string;
  license?: string;
  fileType?: number;
  /** `<architecture>.block_count`, `.context_length`, `.embedding_length`. */
  blockCount?: number;
  contextLength?: number;
  embeddingLength?: number;
  /** `<architecture>.attention.head_count` and `.head_count_kv`: one number, or one per layer. */
  headCount?: number | readonly number[];
  headCountKv?: number | readonly number[];
  keyLength?: number;
  valueLength?: number;
  fullAttentionInterval?: number;
  slidingWindow?: number;
  /** `clip.has_vision_encoder` and `clip.projector_type`, as a projector file has them. */
  projector?: { hasVisionEncoder?: boolean; type?: string };
  /** More pairs, written before the tokenizer pairs. */
  extra?: readonly FakeGgufEntry[];
  /** The file is padded with zero bytes to this length (a "tensor data" tail). */
  padTo?: number;
  /** The first four bytes; `GGUF`. Anything else makes a broken file. */
  magic?: string;
  /** Cut the file to this many bytes (an incomplete header). */
  cutAt?: number;
}

const TYPE = { uint32: 4, bool: 7, string: 8, array: 9, uint64: 10 } as const;

const u32 = (value: number): Buffer => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
};
const u64 = (value: number | bigint): Buffer => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(value));
  return bytes;
};
const text = (value: string): Buffer => {
  const body = Buffer.from(value, 'utf8');
  return Buffer.concat([u64(body.length), body]);
};

/** A number (uint32) or a bigint (uint64) with its type tag. */
const encodeNumeric = (value: number | bigint): Buffer =>
  typeof value === 'number'
    ? Buffer.concat([u32(TYPE.uint32), u32(value)])
    : Buffer.concat([u32(TYPE.uint64), u64(value)]);

/** A string or a boolean with its type tag. */
const encodeText = (value: string | boolean): Buffer =>
  typeof value === 'string'
    ? Buffer.concat([u32(TYPE.string), text(value)])
    : Buffer.concat([u32(TYPE.bool), Buffer.from([value ? 1 : 0])]);

/** An array of uint32 with its type tag. */
const encodeArray = (value: readonly number[]): Buffer =>
  Buffer.concat([
    u32(TYPE.array),
    u32(TYPE.uint32),
    u64(value.length),
    ...value.map((item) => u32(item)),
  ]);

/** The type tag and bytes of one value. */
function encode(value: FakeGgufValue): Buffer {
  if (typeof value === 'object') {
    return encodeArray(value);
  }
  return typeof value === 'number' || typeof value === 'bigint'
    ? encodeNumeric(value)
    : encodeText(value);
}

/** The facts of a spec as pairs, in the order a real file lists them. */
function factsOf(spec: FakeGgufSpec): FakeGgufEntry[] {
  const arch = spec.architecture ?? 'qwen35';
  const pairs: [string, FakeGgufValue | undefined][] = [
    ['general.architecture', arch],
    ['general.name', spec.name],
    ['general.size_label', spec.sizeLabel],
    ['general.license', spec.license],
    ['general.file_type', spec.fileType],
    [`${arch}.block_count`, spec.blockCount],
    [`${arch}.context_length`, spec.contextLength],
    [`${arch}.embedding_length`, spec.embeddingLength],
    [`${arch}.attention.head_count`, spec.headCount],
    [`${arch}.attention.head_count_kv`, spec.headCountKv],
    [`${arch}.attention.key_length`, spec.keyLength],
    [`${arch}.attention.value_length`, spec.valueLength],
    [`${arch}.full_attention_interval`, spec.fullAttentionInterval],
    [`${arch}.attention.sliding_window`, spec.slidingWindow],
    ['clip.has_vision_encoder', spec.projector?.hasVisionEncoder],
    ['clip.projector_type', spec.projector?.type],
  ];
  return pairs.flatMap(([key, value]) => (value === undefined ? [] : [[key, value] as const]));
}

/** `bytes` followed by zero bytes up to `length` (untouched when it is already that long). */
const padded = (bytes: Buffer, length: number): Buffer =>
  Buffer.concat([bytes, Buffer.alloc(Math.max(0, length - bytes.length))]);

/**
 * The bytes of a small, valid GGUF v3 file for tests: `GGUF`, version 3, no tensors, the facts of
 * `spec` as key-value pairs, then the tokenizer key a real file puts last, then zero padding. The header reader of
 * `core/llm-runtime` stops at the first `tokenizer.` key, so the file reads complete from a few hundred bytes.
 */
export function makeFakeGguf(spec: FakeGgufSpec = {}): Uint8Array {
  const pairs = [
    ...factsOf(spec),
    ...(spec.extra ?? []),
    ['tokenizer.ggml.model', 'gpt2'] as const,
  ];
  const header = Buffer.concat([
    Buffer.from(spec.magic ?? 'GGUF', 'latin1'),
    u32(3),
    u64(0),
    u64(pairs.length),
    ...pairs.map(([key, value]) => Buffer.concat([text(key), encode(value)])),
  ]);
  const whole = padded(header, spec.padTo ?? 0).subarray(0, spec.cutAt);
  return new Uint8Array(whole.buffer, whole.byteOffset, whole.length);
}
