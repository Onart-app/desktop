import { z } from 'zod';

/** A regular expression given as its source text; the schema checks that it compiles. */
const RegexSourceSchema = z
  .string()
  .min(1)
  .refine(
    (source) => {
      try {
        new RegExp(source);
        return true;
      } catch {
        return false;
      }
    },
    { message: 'Not a valid regular expression' },
  );

/**
 * How the LoRA catalog recognises a compatible file from its safetensors header. Key names and shapes decide; metadata is only a tiebreaker, since many
 * files carry none. Every key is matched after `normalizeLoraKey` (prefix stripped, kohya
 * paths dotted), so the patterns below are written against the dotted, prefix-free form.
 */
export const LoraMatchSchema = z.strictObject({
  /** Each pattern must match at least one tensor key. */
  keys: z.array(RegexSourceSchema).min(1),
  /** A key matching any of these marks another architecture (e.g. Krea 2's `attn.to_gate`). */
  forbidKeys: z.array(RegexSourceSchema).optional(),
  /**
   * The model's block count. The block index is the first number in the key; among the keys
   * matching `keys[0]` none may reach `blocks` (a LoRA may train only some blocks, so fewer
   * is fine, and a model with more blocks is refused).
   */
  blocks: z.int().positive().optional(),
  /**
   * The input dimension of one `lora_A` / `lora_down` weight (shape `[rank, in]`, so
   * `shape[1]`). `key` is a regular expression source over the normalised key and must name
   * the A / down tensor itself, e.g. `^transformer_blocks\.\d+\.attn\.to_q\.lora_(A|down)`;
   * the first tensor in key order that matches is read and its in-dim must equal `dim`.
   */
  inDim: z.strictObject({ key: RegexSourceSchema, dim: z.int().positive() }).optional(),
  /**
   * The patterns only recognise a LoRA, not one made for this model (a model the studio holds no key map of): a file that passes is
   * `unknown`, never `compatible`, so nothing reads as checked that was not.
   */
  generic: z.literal(true).optional(),
  /**
   * The patterns were read from the model's own installed file (`deriveLoraMatch`), not by hand: a file that passes is `compatible`,
   * and one that does not stays `unknown`, never `incompatible`, since a pattern read from one file's naming would refuse LoRAs
   * written in another naming of the same model (diffusers against native).
   */
  derived: z.literal(true).optional(),
  /** Tiebreaker: header metadata key → accepted values (e.g. `ss_base_model_version`). */
  metadata: z.record(z.string().min(1), z.array(z.string().min(1)).min(1)).optional(),
});
/** How the LoRA catalog recognises a compatible file. */
export type LoraMatch = z.infer<typeof LoraMatchSchema>;

/** The strength slider of a LoRA: a range, a step and a default inside the range. */
const LoraStrengthSchema = z
  .strictObject({
    min: z.number(),
    max: z.number(),
    step: z.number().positive(),
    default: z.number(),
  })
  .refine((s) => s.min <= s.default && s.default <= s.max, {
    message: 'Expected min <= default <= max',
  });

/**
 * A Hugging Face repo id, `<owner>/<repo>`: word characters, dots and dashes, each
 * part 1..96 long and never `.` or `..`. Lives here so the manifest can name its hub bases;
 * `lora-hub.ts` re-exports it.
 */
export const HfRepoIdSchema = z
  .string()
  .regex(/^[\w.-]{1,96}\/[\w.-]{1,96}$/)
  .refine((id) => id.split('/').every((part) => part !== '.' && part !== '..'), {
    message: 'A repo id part may not be . or ..',
  });
/** A Hugging Face repo id, `<owner>/<repo>`. */
export type HfRepoId = z.infer<typeof HfRepoIdSchema>;

/**
 * Where the studio may offer LoRAs for a model from Hugging Face: the repo ids
 * whose `base_model:adapter:` LoRAs this model takes (Qwen-Image 2.1: `Qwen/Qwen-Image-2.1`).
 */
export const LoraHubSchema = z.strictObject({
  baseModels: z.array(HfRepoIdSchema).min(1),
  /**
   * The names Civitai gives the model's family (`SDXL 1.0`, `Flux.1 D`; its `baseModel` values), when the table beside the family's
   * Hugging Face bases ({@link CIVITAI_BASES}) is to be overridden: `[]` says the family has no Civitai LoRAs. Absent: the table decides.
   */
  civitaiBases: z.array(z.string().min(1).max(60)).max(8).optional(),
});
/** Where the studio may offer LoRAs for a model from Hugging Face. */
export type LoraHub = z.infer<typeof LoraHubSchema>;

/**
 * The Civitai `baseModel` names of the families' Hugging Face bases, by the base's repo id: the data the
 * «LoRA» catalog asks Civitai for. A base absent from the table has no Civitai name, so a family made only of such bases
 * (Qwen-Image 2.1, OmniGen2, PixelDiT, MOSS-Image, NewBie) lists no Civitai rows and its choice of source has no Civitai.
 */
export const CIVITAI_BASES: Readonly<Record<string, readonly string[]>> = {
  'black-forest-labs/FLUX.1-dev': ['Flux.1 D'],
  'black-forest-labs/FLUX.1-schnell': ['Flux.1 S'],
  'black-forest-labs/FLUX.1-Krea-dev': ['Flux.1 Krea'],
  'black-forest-labs/FLUX.2-klein-base-4B': ['Flux.2 Klein 4B'],
  'black-forest-labs/FLUX.2-klein-4B': ['Flux.2 Klein 4B'],
  'black-forest-labs/FLUX.2-klein-base-9B': ['Flux.2 Klein 9B'],
  'black-forest-labs/FLUX.2-klein-9B': ['Flux.2 Klein 9B'],
  'stabilityai/stable-diffusion-xl-base-1.0': ['SDXL 1.0'],
  'stabilityai/stable-diffusion-3.5-large': ['SD 3.5 Large'],
  'HiDream-ai/HiDream-I1-Full': ['HiDream'],
  'HiDream-ai/HiDream-I1-Dev': ['HiDream'],
  'HiDream-ai/HiDream-I1-Fast': ['HiDream'],
  'lodestones/Chroma1-HD': ['Chroma'],
  'lodestones/Chroma1-Base': ['Chroma'],
  'lodestones/Chroma': ['Chroma'],
  'Tongyi-MAI/Z-Image-Turbo': ['ZImageTurbo'],
  'circlestone-labs/Anima': ['Anima'],
  'krea/Krea-2-Raw': ['Krea 2'],
};

/**
 * The Civitai base names of a model's hub (none for a model with no hub or a family Civitai has no name for): its own
 * `civitaiBases` when it gives them, else the names {@link CIVITAI_BASES} holds for its Hugging Face bases, each once.
 */
export function civitaiBasesOf(hub: LoraHub | undefined): string[] {
  if (hub === undefined) {
    return [];
  }
  const names = hub.civitaiBases ?? hub.baseModels.flatMap((base) => CIVITAI_BASES[base] ?? []);
  return [...new Set(names)];
}

/** A manifest's `loras` block: present only when the model takes LoRAs. */
export const ManifestLorasSchema = z.strictObject({
  /** The most LoRAs one request may chain. */
  max: z.int().positive(),
  strength: LoraStrengthSchema,
  match: LoraMatchSchema,
  /** Absent: the model takes LoRAs from the drop folder only (no «Hugging Face» view). */
  hub: LoraHubSchema.optional(),
  /**
   * The model's graph has a text encoder a LoRA's encoder half can patch: a file whose header holds text-encoder tensors is then
   * applied whole (`LoraLoader`, model and clip). Absent: the half is dropped and the request says so.
   */
  encoder: z.literal(true).optional(),
  /**
   * The model family's name as the templates index gives it («FLUX.2 Dev»): what the Hugging Face list searches for when `hub` names
   * no base model. Absent: the model's label.
   */
  family: z.string().min(1).optional(),
});
/** A manifest's `loras` block. */
export type ManifestLoras = z.infer<typeof ManifestLorasSchema>;
