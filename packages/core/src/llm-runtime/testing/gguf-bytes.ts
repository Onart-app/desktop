// Builders of GGUF header bytes for tests: the reader, the catalog and the estimate are tested on real byte layouts,
// not on parsed objects. Nothing here is a tensor: a header with its pairs is all the studio reads.

/** A value of a test pair, tagged by its GGUF type. */
export type GgufTestValue =
  | { readonly u32: number }
  | { readonly u64: number }
  | { readonly f32: number }
  | { readonly bool: boolean }
  | { readonly str: string }
  | { readonly u32s: readonly number[] }
  | { readonly strs: readonly string[] };

/** A key and its value. */
export type GgufTestPair = readonly [key: string, value: GgufTestValue];

/** Options of {@link ggufBytes}. */
export interface GgufBytesOptions {
  /** The version field (default 3). */
  readonly version?: number;
  /** The key-value count the header claims; the number of pairs by default. */
  readonly pairCount?: number;
  /** Tensor infos after the pairs, no weight behind them: a name and its dimensions in ggml's order (the reverse of torch's). */
  readonly tensors?: readonly { readonly name: string; readonly dims: readonly number[] }[];
  /** Cut the result to this many bytes, to test a header read too early. */
  readonly truncateTo?: number;
}

class Writer {
  readonly #chunks: Uint8Array[] = [];

  bytes(chunk: Uint8Array): void {
    this.#chunks.push(chunk);
  }

  u32(value: number): void {
    const view = new DataView(new ArrayBuffer(4));
    view.setUint32(0, value, true);
    this.bytes(new Uint8Array(view.buffer));
  }

  u64(value: number): void {
    const view = new DataView(new ArrayBuffer(8));
    view.setBigUint64(0, BigInt(value), true);
    this.bytes(new Uint8Array(view.buffer));
  }

  f32(value: number): void {
    const view = new DataView(new ArrayBuffer(4));
    view.setFloat32(0, value, true);
    this.bytes(new Uint8Array(view.buffer));
  }

  string(value: string): void {
    const encoded = new TextEncoder().encode(value);
    this.u64(encoded.byteLength);
    this.bytes(encoded);
  }

  done(): Uint8Array {
    const size = this.#chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
    const out = new Uint8Array(size);
    let at = 0;
    for (const chunk of this.#chunks) {
      out.set(chunk, at);
      at += chunk.byteLength;
    }
    return out;
  }
}

/** The GGUF value type and the writer of a scalar or an array, by the tag a test value carries. */
const WRITERS: readonly (readonly [tag: string, write: (writer: Writer, value: never) => void])[] =
  [
    [
      'u32',
      (writer, value: { u32: number }) => {
        writer.u32(4);
        writer.u32(value.u32);
      },
    ],
    [
      'u64',
      (writer, value: { u64: number }) => {
        writer.u32(10);
        writer.u64(value.u64);
      },
    ],
    [
      'f32',
      (writer, value: { f32: number }) => {
        writer.u32(6);
        writer.f32(value.f32);
      },
    ],
    [
      'bool',
      (writer, value: { bool: boolean }) => {
        writer.u32(7);
        writer.bytes(new Uint8Array([value.bool ? 1 : 0]));
      },
    ],
    [
      'str',
      (writer, value: { str: string }) => {
        writer.u32(8);
        writer.string(value.str);
      },
    ],
    [
      'u32s',
      (writer, value: { u32s: readonly number[] }) => {
        writer.u32(9);
        writer.u32(4);
        writer.u64(value.u32s.length);
        for (const item of value.u32s) {
          writer.u32(item);
        }
      },
    ],
    [
      'strs',
      (writer, value: { strs: readonly string[] }) => {
        writer.u32(9);
        writer.u32(8);
        writer.u64(value.strs.length);
        for (const item of value.strs) {
          writer.string(item);
        }
      },
    ],
  ];

const writeValue = (writer: Writer, value: GgufTestValue): void => {
  const entry = WRITERS.find(([tag]) => tag in value);
  if (entry === undefined) {
    throw new Error('unknown test value');
  }
  (entry[1] as (writer: Writer, value: GgufTestValue) => void)(writer, value);
};

const cut = (bytes: Uint8Array, to: number | undefined): Uint8Array =>
  to === undefined ? bytes : bytes.subarray(0, to);

/** The bytes of a GGUF header holding `pairs`, in order, then the tensor infos of `options.tensors` (no weight follows). */
export const ggufBytes = (
  pairs: readonly GgufTestPair[],
  options: GgufBytesOptions = {},
): Uint8Array => {
  const writer = new Writer();
  writer.u32(0x46_55_47_47);
  writer.u32(options.version ?? 3);
  const tensors = options.tensors ?? [];
  writer.u64(tensors.length);
  writer.u64(options.pairCount ?? pairs.length);
  for (const [key, value] of pairs) {
    writer.string(key);
    writeValue(writer, value);
  }
  for (const [at, { name, dims }] of tensors.entries()) {
    writer.string(name);
    writer.u32(dims.length);
    for (const dim of dims) {
      writer.u64(dim);
    }
    writer.u32(0);
    writer.u64(at * 32);
  }
  return cut(writer.done(), options.truncateTo);
};

/** The shape of the model a {@link modelHeader} describes. */
export interface ModelHeaderShape {
  readonly architecture: string;
  readonly name?: string;
  readonly blocks?: number;
  readonly contextLength?: number;
  readonly embedding?: number;
  readonly heads?: number;
  /** One number for the whole model, or one per layer. */
  readonly headsKv?: number | readonly number[];
  readonly keyLength?: number;
  readonly valueLength?: number;
  readonly fullAttentionInterval?: number;
  readonly fileType?: number;
  /** `<arch>.pooling_type`: set on an embedding or ranking model. */
  readonly poolingType?: number;
  /** Add a tokenizer key after the model's, to show the reader stops there. */
  readonly tokenizer?: boolean;
}

/** A pair of the model's own architecture (`<arch>.<key>`) with a whole-number value, or nothing when the value is absent. */
const own = (arch: string, key: string, value: number | undefined): GgufTestPair[] =>
  value === undefined ? [] : [[`${arch}.${key}`, { u32: value }]];

type CountField = 'blocks' | 'contextLength' | 'embedding' | 'heads';
type OptionalField = 'keyLength' | 'valueLength' | 'fullAttentionInterval' | 'poolingType';

/** The whole-number keys that come before the KV head count: key, shape field and the default. */
const LEADING: readonly (readonly [string, CountField, number])[] = [
  ['block_count', 'blocks', 32],
  ['context_length', 'contextLength', 262_144],
  ['embedding_length', 'embedding', 2560],
  ['attention.head_count', 'heads', 16],
];

/** The whole-number keys that come after it and are written only when the shape sets them. */
const TRAILING: readonly (readonly [string, OptionalField])[] = [
  ['attention.key_length', 'keyLength'],
  ['attention.value_length', 'valueLength'],
  ['full_attention_interval', 'fullAttentionInterval'],
  ['pooling_type', 'poolingType'],
];

const generalPairs = (shape: ModelHeaderShape): GgufTestPair[] => [
  ['general.architecture', { str: shape.architecture }],
  ['general.name', { str: shape.name ?? 'Test Model' }],
  ['general.file_type', { u32: shape.fileType ?? 18 }],
];

const kvPair = (arch: string, kv: number | readonly number[]): GgufTestPair => [
  `${arch}.attention.head_count_kv`,
  typeof kv === 'number' ? { u32: kv } : { u32s: kv },
];

const tokenizerPairs = (shape: ModelHeaderShape): GgufTestPair[] =>
  shape.tokenizer === true
    ? [
        ['tokenizer.ggml.model', { str: 'gpt2' }],
        ['tokenizer.ggml.tokens', { strs: ['a', 'b'] }],
      ]
    : [];

/** The pairs of a text model's header: Qwen3.5-4B-like numbers unless the shape says otherwise. */
export const modelPairs = (shape: ModelHeaderShape): GgufTestPair[] => {
  const { architecture: arch } = shape;
  return [
    ...generalPairs(shape),
    ...LEADING.flatMap(([key, field, fallback]) => own(arch, key, shape[field] ?? fallback)),
    kvPair(arch, shape.headsKv ?? 4),
    ...TRAILING.flatMap(([key, field]) => own(arch, key, shape[field])),
    ...tokenizerPairs(shape),
  ];
};

/** The bytes of a text model's header (see {@link modelPairs}). */
export const modelHeader = (shape: ModelHeaderShape, options: GgufBytesOptions = {}): Uint8Array =>
  ggufBytes(modelPairs(shape), options);

/** The bytes of a vision projector's header. */
export const projectorHeader = (hasVision = true, type = 'qwen3vl_merger'): Uint8Array =>
  ggufBytes([
    ['general.architecture', { str: 'clip' }],
    ['clip.has_vision_encoder', { bool: hasVision }],
    ['clip.projector_type', { str: type }],
  ]);
