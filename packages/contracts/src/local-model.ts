import { z } from 'zod';

import { FileBytesSchema } from './download.ts';
import { Sha256Schema } from './ids.ts';
import { FileSignatureSchema } from './manifest-catalog.ts';

// A model file the user placed in `checkpoints`, `diffusion_models` or `unet`: what a scan keeps of it between runs, in
// `data/cache/local-models.json`, and how the catalog shows one.

/** The model folders a scan looks in (the engine reads `unet` as `diffusion_models`). */
export const LOCAL_PLACES = ['checkpoints', 'diffusion_models', 'unet'] as const;
/** A model folder a scan looks in. */
export const LocalPlaceSchema = z.enum(LOCAL_PLACES);
/** A model folder a scan looks in. */
export type LocalPlace = z.infer<typeof LocalPlaceSchema>;

/** The folder a model file's loader reads: `checkpoints` for a whole checkpoint, `diffusion_models` for a bare diffusion file. */
export const LocalFolderSchema = z.enum(['checkpoints', 'diffusion_models']);
/** The folder a model file's loader reads. */
export type LocalFolder = z.infer<typeof LocalFolderSchema>;

/** The `modelspec` words a safetensors file carries about itself: shown, never deciding what family it is. */
export const LocalSpecSchema = z.object({
  architecture: z.string().optional(),
  title: z.string().optional(),
  author: z.string().optional(),
  description: z.string().optional(),
  license: z.string().optional(),
});
/** The `modelspec` words of a file. */
export type LocalSpec = z.infer<typeof LocalSpecSchema>;

/** The parts of a model a file may hold alone: a text encoder, a VAE, a ControlNet. Such a file is no model, whatever its folder. */
export const LOCAL_PARTS = ['encoder', 'vae', 'controlnet'] as const;
/** A part of a model a file holds alone. */
export type LocalPart = (typeof LOCAL_PARTS)[number];

/** The version of the reader of a file's header: a read of an older one is made again at the next scan, its hash kept. */
export const LOCAL_READ_REV = 2;

/**
 * What a file's header says of it: `tensors` (a safetensors file with keys of a model: `signature`, `shape` and the rest are set),
 * `headerless` (a format with no header to read), `gguf` (read by its tensor infos; the engine cannot load it yet) or `unreadable` (a
 * safetensors file whose header is no header). `lora` marks keys of a LoRA; `part` a file that holds one part of a model only;
 * `foreign` a quant layout the engine has no loader for; `attentionWidth` is the cross-attention's input width, which tells the size a
 * UNet was trained at; `rev` is the {@link LOCAL_READ_REV} the read was made by.
 */
export const LocalReadSchema = z.object({
  kind: z.enum(['tensors', 'headerless', 'gguf', 'unreadable']),
  rev: z.int().positive().optional(),
  signature: FileSignatureSchema.optional(),
  shape: z.enum(['whole', 'bare', 'half']).optional(),
  lora: z.literal(true).optional(),
  part: z.enum(LOCAL_PARTS).optional(),
  foreign: z.literal(true).optional(),
  attentionWidth: z.int().positive().optional(),
  spec: LocalSpecSchema.optional(),
});
/** What a file's header says of it. */
export type LocalRead = z.infer<typeof LocalReadSchema>;

/** One model file a scan found, as `data/cache/local-models.json` keeps it. */
export const StoredLocalFileSchema = z.object({
  /** The model root it lies in. */
  root: z.string().min(1),
  place: LocalPlaceSchema,
  /** The name the engine lists, relative to the folder, `\` between segments. */
  file: z.string().min(1),
  path: z.string().min(1),
  bytes: FileBytesSchema,
  mtimeMs: z.number().nonnegative(),
  read: LocalReadSchema,
  /** The engine's list gives this name from more than one folder. */
  twoFolders: z.literal(true).optional(),
  /** The content hash, counted in the background; absent until it is. */
  sha256: Sha256Schema.optional(),
});
/** One model file a scan found. */
export type StoredLocalFile = z.infer<typeof StoredLocalFileSchema>;

/** `data/cache/local-models.json`: every file the last scan found. */
export const LocalModelsFileSchema = z.object({
  version: z.literal(1),
  files: z.array(StoredLocalFileSchema),
});
/** `data/cache/local-models.json`. */
export type LocalModelsFile = z.infer<typeof LocalModelsFileSchema>;

/** How a local model's family was settled: read from the file, chosen by the user, or not at all (the generic graph, or nothing yet). */
export const FAMILY_FROMS = ['file', 'chosen', 'none'] as const;
/** How a local model's family was settled. */
export const FamilyFromSchema = z.enum(FAMILY_FROMS);
/** How a local model's family was settled. */
export type FamilyFrom = z.infer<typeof FamilyFromSchema>;

/**
 * What a row of the catalog says of a model file of the user's own: the file and its folder; the `family` (the entry whose graph or
 * parameters it runs on; absent on the generic graph with none) and how it was settled; the `candidates` the select «Родина» may offer
 * (the entries of the file's own signature first, `generic` among them for a whole checkpoint); `similar`, the entry a file with only
 * the key names of it looks like; the file's own word `architecture`; `labels`, the names of those entries. `refusal` says what kind of
 * reason a file that cannot run has: a `part` of a model, a `format` the engine does not read, a family `engine` waits for. `verified`
 * is set on a file that runs: `true` once a frame made with it has finished on this PC, `false` before (the mark «не перевірено»).
 */
export const DiffusionLocalSchema = z.object({
  file: z.string().min(1),
  folder: LocalFolderSchema,
  family: z.string().min(1).optional(),
  familyFrom: FamilyFromSchema,
  candidates: z.array(z.string().min(1)),
  similar: z.string().min(1).optional(),
  architecture: z.string().optional(),
  refusal: z.enum(['part', 'format', 'engine']).optional(),
  verified: z.boolean().optional(),
  /** The names of the entries `family`, `similar` and `candidates` point at (`generic` has none: the client words it), by entry id. */
  labels: z.record(z.string(), z.string()).optional(),
});
/** What a row says of a model file of the user's own. */
export type DiffusionLocal = z.infer<typeof DiffusionLocalSchema>;
