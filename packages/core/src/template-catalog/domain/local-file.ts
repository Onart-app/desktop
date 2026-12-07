/**
 * A model file the user dropped in `checkpoints`, `diffusion_models` or `unet`: what a scan knows of it (the place, the
 * name, what its header says) and the id it keeps through every state. Pure: no file is opened here.
 */
import { createHash } from 'node:crypto';

import { isRecord, LOCAL_READ_REV } from '@onart/contracts';

import { readGgufTensors } from '../../llm-runtime/index.ts';
import { readSafetensorsHeader } from '../../loras/index.ts';
import { GENERIC_LORA_KEYS } from './entry-build.ts';
import { readFileHeader } from './signature.ts';

import type { LocalFolder, LocalPlace, LocalRead, LocalSpec } from '@onart/contracts';

/** The loader folder of a place: `unet` is the engine's alias of `diffusion_models`, so a file there loads as one of it. */
export const folderOfPlace = (place: LocalPlace): LocalFolder =>
  place === 'unet' ? 'diffusion_models' : place;

/** Formats with no safetensors header to read: the family cannot be told, the engine may still load them. */
const HEADERLESS = ['.ckpt', '.pt', '.pth', '.bin', '.sft', '.pt2', '.pkl'] as const;
/** The extensions a scan lists. */
export const MODEL_EXTENSIONS = ['.safetensors', '.gguf', ...HEADERLESS] as const;

/** What a file's name says of its format; `undefined` for a name that is no model file. */
export type FileKind = 'safetensors' | 'gguf' | 'headerless';

const extensionOf = (file: string): string => {
  const base = file.slice(file.lastIndexOf('\\') + 1).toLowerCase();
  return base.includes('.') ? base.slice(base.lastIndexOf('.')) : '';
};

/** The format a file name says, or `undefined` when it is no model file the engine reads. */
export function kindOfName(file: string): FileKind | undefined {
  const extension = extensionOf(file);
  if (extension === '.safetensors') {
    return 'safetensors';
  }
  if (extension === '.gguf') {
    return 'gguf';
  }
  return (HEADERLESS as readonly string[]).includes(extension) ? 'headerless' : undefined;
}

/** Whether a name is one part of a multi-file model (`model-00001-of-00002.safetensors`). */
export const isShardName = (file: string): boolean => /-\d{5}-of-\d{5}(?=\.|$)/i.test(file);

/** The longest slug of a file's name in a model id (`local-` and `-` and 8 hex around it make the 64). */
const SLUG_MAX = 49;

/** The slug of a file's name for its id: lower case, letters and digits, `-` between, never empty. */
function slugOf(file: string): string {
  const base = file.slice(file.lastIndexOf('\\') + 1);
  const bare = base.includes('.') ? base.slice(0, base.lastIndexOf('.')) : base;
  const slug = bare
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replaceAll(/-+$/g, '');
  return slug === '' ? 'model' : slug;
}

/**
 * The id of a file's model: `local-<slug of the name>-<8 hex of folder, name, size>`. Known at the scan, so one file keeps one id
 * through every state; the same file in another root or in `unet` instead of `diffusion_models` keeps it, a rename does not.
 */
export function localIdOf(file: { folder: LocalFolder; file: string; bytes: number }): string {
  const hash = createHash('sha256')
    .update(`${file.folder}\n${file.file}\n${String(file.bytes)}`)
    .digest('hex')
    .slice(0, 8);
  return `local-${slugOf(file.file)}-${hash}`;
}

const SPEC_FIELDS = ['architecture', 'title', 'author', 'description', 'license'] as const;
const SPEC_MAX = 400;

function specOf(metadata: Readonly<Record<string, string>>): LocalSpec | undefined {
  const found = Object.fromEntries(
    SPEC_FIELDS.flatMap((field) => {
      const value = metadata[`modelspec.${field}`]?.trim();
      return value === undefined || value === '' ? [] : [[field, value.slice(0, SPEC_MAX)]];
    }),
  ) as LocalSpec;
  return Object.keys(found).length === 0 ? undefined : found;
}

const LORA_PATTERNS = GENERIC_LORA_KEYS.map((pattern) => new RegExp(pattern));

/** The cross-attention's input width of the first block that has one, or `undefined`. */
function attentionWidthOf(
  tensors: readonly { readonly key: string; readonly shape: readonly number[] }[],
): number | undefined {
  const width = tensors.find(({ key }) => key.endsWith('attn2.to_k.weight'))?.shape[1];
  return width === undefined || width <= 0 ? undefined : width;
}

/** What a safetensors header says of its file: LoRA or not, its signature and shape, the size it was trained at and its own words. */
export const readLocalHeader = (raw: unknown): LocalRead => ({
  ...readRaw(raw),
  rev: LOCAL_READ_REV,
});

function readRaw(raw: unknown): LocalRead {
  const header = readSafetensorsHeader(raw);
  if (header === undefined || !isRecord(raw)) {
    return { kind: 'unreadable' };
  }
  const keys = header.tensors.map(({ key }) => key);
  if (LORA_PATTERNS.every((pattern) => keys.some((key) => pattern.test(key)))) {
    return { kind: 'tensors', lora: true };
  }
  const read = readFileHeader(raw);
  if (read === undefined) {
    return { kind: 'unreadable' };
  }
  const spec = specOf(header.metadata);
  const width = attentionWidthOf(header.tensors);
  return {
    kind: 'tensors',
    signature: read.signature,
    shape: read.shape,
    ...(read.part === undefined ? {} : { part: read.part }),
    ...(read.foreign === true ? { foreign: true as const } : {}),
    ...(width === undefined ? {} : { attentionWidth: width }),
    ...(spec === undefined ? {} : { spec }),
  };
}

/** How much of a GGUF's head a scan reads: the tensor infos of a diffusion model lie within 262 KB, the metadata before them is short. */
export const GGUF_HEAD_BYTES = 2 * 1024 * 1024;

/**
 * What a GGUF's head says of its file: its tensors' names and dimensions go through the one signature reader as a safetensors header
 * would (the family's own `exact`, whatever the quant), so a quant reads as the family it was made from. A head that cannot be read
 * leaves the file a `gguf` with no signature.
 */
export function readLocalGguf(head: Uint8Array): LocalRead {
  const tensors = readGgufTensors(head);
  const raw =
    'tensors' in tensors
      ? Object.fromEntries(tensors.tensors.map(({ key, shape }) => [key, { shape }]))
      : undefined;
  const read = raw === undefined ? undefined : readRaw(raw);
  return {
    ...(read?.kind === 'tensors' ? { ...read, kind: 'gguf' as const } : { kind: 'gguf' as const }),
    rev: LOCAL_READ_REV,
  };
}

/** What a file is before its header is read: the format its name says. */
export const readOfKind = (kind: Exclude<FileKind, 'safetensors'>): LocalRead => ({
  kind: kind === 'gguf' ? 'gguf' : 'headerless',
  rev: LOCAL_READ_REV,
});
