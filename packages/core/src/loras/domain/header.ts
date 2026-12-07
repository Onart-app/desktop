import { isRecord, normalizeLoraKey } from '@onart/contracts';

/** One tensor of a LoRA file: its key as `normalizeLoraKey` writes it, and its shape. */
export interface LoraTensor {
  readonly key: string;
  readonly shape: readonly number[];
}

/** What the catalog reads from a safetensors header (research/11): metadata and tensor keys. */
export interface LoraHeader {
  /** The header's `__metadata__` strings; empty when the file carries none. */
  readonly metadata: Readonly<Record<string, string>>;
  /** Every tensor, sorted by normalised key so "the first tensor" is the same on every read. */
  readonly tensors: readonly LoraTensor[];
}

/** A safetensors header as the file writes it: the metadata strings and every tensor under its own key, in the file's order. */
export interface SafetensorsHeader {
  /** The header's `__metadata__` strings; empty when the file carries none. */
  readonly metadata: Readonly<Record<string, string>>;
  /** Every tensor with its key as written (no prefix removed) and its shape. */
  readonly tensors: readonly LoraTensor[];
}

const isShape = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.every((dim) => typeof dim === 'number' && Number.isInteger(dim) && dim >= 0);

/**
 * Shapes the parsed JSON of a safetensors header into its metadata and tensors, keys untouched. An entry that is not a tensor
 * description (no integer `shape`) is skipped; `__metadata__` keeps only string values. The one reader of that parsing: the LoRA
 * catalog normalises its keys on top (`parseLoraHeader`), the model families read them as written (`signatureOf`).
 * @returns `undefined` when the JSON is not an object at all, or holds no tensor.
 */
export function readSafetensorsHeader(raw: unknown): SafetensorsHeader | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const metadata: Record<string, string> = {};
  const rawMetadata = raw.__metadata__;
  if (isRecord(rawMetadata)) {
    for (const [name, value] of Object.entries(rawMetadata)) {
      if (typeof value === 'string') {
        metadata[name] = value;
      }
    }
  }
  const tensors: LoraTensor[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (key !== '__metadata__' && isRecord(value) && isShape(value.shape)) {
      tensors.push({ key, shape: value.shape });
    }
  }
  return tensors.length === 0 ? undefined : { metadata, tensors };
}

/**
 * Shapes the parsed JSON of a safetensors header into a `LoraHeader`: the tensors under their normalised keys, sorted.
 * @returns `undefined` when the JSON is not an object at all, or holds no tensor.
 */
export function parseLoraHeader(raw: unknown): LoraHeader | undefined {
  const header = readSafetensorsHeader(raw);
  if (header === undefined) {
    return undefined;
  }
  const tensors = header.tensors.map(({ key, shape }) => ({ key: normalizeLoraKey(key), shape }));
  tensors.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return { metadata: header.metadata, tensors };
}
