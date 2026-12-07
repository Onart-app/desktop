import { z } from 'zod';

import { BytesSchema } from './download.ts';
import { Sha256Schema, TimestampSchema } from './ids.ts';
import { HfRepoIdSchema } from './manifest-loras.ts';
import { PathPairSchema } from './paths.ts';

/** How a LoRA file relates to a model, judged by the manifest's `match`. */
export const LoraCompatibilitySchema = z.enum(['compatible', 'incompatible', 'unknown']);
/** How a LoRA file relates to a model. */
export type LoraCompatibility = z.infer<typeof LoraCompatibilitySchema>;

/**
 * Where a file's trigger words came from, in order of trust: `user` (the user's own),
 * `card` (the Hugging Face card's `instance_prompt`), `file` (its safetensors header), `readme`
 * and `examples` (heuristics over the card's text and widget prompts). Computed at each read, never stored.
 */
export const LoraTriggerSourceSchema = z.enum(['user', 'card', 'file', 'readme', 'examples']);
/** Where a file's trigger words came from. */
export type LoraTriggerSource = z.infer<typeof LoraTriggerSourceSchema>;

/**
 * Where a catalog file was downloaded from: the repo, the pinned commit, the path inside
 * the repo and the repo's page. Present only for a file the studio fetched itself.
 */
export const LoraOriginSchema = z.object({
  repo: HfRepoIdSchema,
  /** The 40-hex commit the file was pinned to. */
  revision: z.string().regex(/^[0-9a-f]{40}$/),
  path: z.string().min(1),
  /** `https://huggingface.co/<repo>`. */
  url: z.url(),
});
/** Where a catalog file was downloaded from. */
export type LoraOrigin = z.infer<typeof LoraOriginSchema>;

/** One file of the LoRA catalog, as `loras.list` returns it. */
export const LoraEntrySchema = z.object({
  /** Path relative to its `loras` folder, as the request and the loader node name it. */
  name: z.string().min(1),
  /** Null until the catalog has hashed the file. */
  sha256: Sha256Schema.nullable(),
  sizeBytes: BytesSchema,
  modifiedAt: TimestampSchema,
  path: PathPairSchema,
  compatibility: LoraCompatibilitySchema,
  /** Why it is incompatible or unrecognised; one human line. */
  reason: z.string().optional(),
  triggerWords: z.array(z.string().min(1)),
  /** What the panel shows: for a file from Hugging Face the repo's name (`<repo> / <file stem>` when the repo has two files here), else the file stem. */
  label: z.string().min(1),
  /** Where `triggerWords` came from; null when there are none. */
  triggerSource: LoraTriggerSourceSchema.nullable(),
  /** The base model the file's own header names (`modelspec.architecture`, else `ss_base_model_version`); absent when it names none. */
  baseModel: z.string().min(1).optional(),
  /** Absent for a file the user dropped in by hand. */
  origin: LoraOriginSchema.optional(),
});
/** One file of the LoRA catalog. */
export type LoraEntry = z.infer<typeof LoraEntrySchema>;

/** Input of `loras.setTriggerWords`: the user's own words for a catalog file. */
export const LoraTriggerWordsInputSchema = z.strictObject({
  /** The catalog name; letter case, `/` and a missing extension are tolerated. */
  name: z.string().min(1),
  /** An empty list forgets them, so the file's own metadata shows again. */
  triggerWords: z.array(z.string().min(1)),
});
/** Input of `loras.setTriggerWords`. */
export type LoraTriggerWordsInput = z.infer<typeof LoraTriggerWordsInputSchema>;

/** Output of `loras.setTriggerWords`: the catalog name and the words `loras.list` now shows. */
export const LoraTriggerWordsSchema = z.object({
  name: z.string().min(1),
  triggerWords: z.array(z.string().min(1)),
});
/** Output of `loras.setTriggerWords`. */
export type LoraTriggerWords = z.infer<typeof LoraTriggerWordsSchema>;
