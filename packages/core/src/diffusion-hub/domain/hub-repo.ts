import { createHash } from 'node:crypto';

import { downloadableFiles } from '../../hub/index.ts';

import type { DownloadableFile, HubRepoRaw } from '../../hub/index.ts';
import type { TemplateEntry } from '@onart/contracts';

// What a Hugging Face repo is to the «Моделі зображень» catalog before any header is read: whether it is a LoRA, which of its files could be a
// model, how it is told apart as a model of the studio and which lists name it. Pure.

/** The smallest a model file is, in bytes: below it a file is an encoder, a VAE, an embedding or a LoRA, never the model a repo stands for. */
const MODEL_MIN_BYTES = 1_000_000_000;

/** The extensions of the files a repo may offer as a model. */
const MODEL_EXTENSIONS = ['.safetensors', '.gguf'] as const;

/** The folders of a Diffusers pipeline: their weights are components, loaded by the pipeline and not by the engine as one file. */
const COMPONENT_FOLDER =
  /^(?:unet|transformer|transformer_\d+|text_encoder(?:_\d+)?|vae(?:_\w+)?|tokenizer(?:_\d+)?|scheduler|image_encoder|feature_extractor|safety_checker|prior|decoder|controlnet|adapter)$/i;

/** The name Diffusers gives the weights of a component. */
const COMPONENT_FILE = /^diffusion_pytorch_model(?:\.|-)/i;

/** Whether a path of a repo is a Diffusers component's file (a component folder in it, or the pipeline's own weight name). */
function isComponent(path: string): boolean {
  const segments = path.split('/');
  const name = segments.at(-1) ?? '';
  return (
    COMPONENT_FILE.test(name) || segments.slice(0, -1).some((part) => COMPONENT_FOLDER.test(part))
  );
}

/** Whether a path names a file the studio could take as a model: `.safetensors` or `.gguf`, not a component of a Diffusers pipeline. */
const looksLikeModel = (path: string): boolean =>
  MODEL_EXTENSIONS.some((extension) => path.toLowerCase().endsWith(extension)) &&
  !isComponent(path);

/** Whether the repo is a Diffusers pipeline (`model_index.json` at its root). */
export const isDiffusersRepo = (repo: Pick<HubRepoRaw, 'siblings'>): boolean =>
  repo.siblings.some((file) => file.path === 'model_index.json');

/**
 * Whether the repo is a LoRA or another adapter the «LoRA» catalog lists: the `lora` tag, or a `base_model:adapter:` relation. The list
 * of this catalog leaves such repos out.
 */
export const isLoraRepo = (repo: Pick<HubRepoRaw, 'tags'>): boolean =>
  repo.tags.some((tag) => {
    const lower = tag.toLowerCase();
    return lower === 'lora' || lower.startsWith('base_model:adapter:');
  });

/**
 * Whether the listing alone (file names, no sizes) shows a file that could be a model: the check a repo gets before its detail is read.
 * A repo that fails it is made of Diffusers folders or holds no weights the engine reads.
 */
export const hasModelFileByName = (repo: Pick<HubRepoRaw, 'siblings'>): boolean =>
  repo.siblings.some((file) => looksLikeModel(file.path));

/**
 * The files of a repo the studio may take as a model, the biggest first (then by path): `.safetensors` and `.gguf` outside the
 * Diffusers components, of {@link MODEL_MIN_BYTES} or more, each with a size and an LFS sha256. Needs the repo's detail: a list call
 * gives no sizes.
 */
export function modelFiles(
  repo: Pick<HubRepoRaw, 'siblings'>,
  minBytes = MODEL_MIN_BYTES,
): DownloadableFile[] {
  return MODEL_EXTENSIONS.flatMap((extension) => downloadableFiles(repo.siblings, extension))
    .filter((file) => looksLikeModel(file.path) && file.bytes >= minBytes)
    .toSorted((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path));
}

/** The longest slug of a repo's name in a model id (`hf-`, `-` and 8 hex around it make the 64). */
const SLUG_MAX = 52;

/**
 * The id of the model a Hugging Face repo makes: `hf-<slug of the repo's id>-<8 hex of the id>`, a plain model id (a repo id has a slash and capitals).
 * It stays through every state of the repo, and two repos whose slugs meet are told apart by the hash.
 */
export function hubModelId(repo: string): string {
  const slug = repo
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replaceAll(/-+$/g, '');
  const hash = createHash('sha256').update(repo).digest('hex').slice(0, 8);
  return `hf-${slug === '' ? 'model' : slug}-${hash}`;
}

/** The relations of the model tree the studio lists for a family's base: its finetunes and its quantizations. */
export const FAMILY_RELATIONS = ['finetune', 'quantized'] as const;

/**
 * The bases the model tree misses or names under another id, whose finetunes are lists of their own: SD 1.5 (both of its ids), the SDXL
 * finetunes that are families themselves (Illustrious, NoobAI, Pony). The index has no entry for them, so no `loras.hub` names them.
 */
const EXTRA_BASES: readonly string[] = [
  'stable-diffusion-v1-5/stable-diffusion-v1-5',
  'runwayml/stable-diffusion-v1-5',
  'OnomaAIResearch/Illustrious-xl-early-release-v0',
  'Laxhar/noobai-XL-1.1',
  'LyliaEngine/Pony_Diffusion_V6_XL',
];

/** The Hugging Face repos the model tree of a family hangs on: the index entries' `loras.hub.baseModels`, then {@link EXTRA_BASES}, each once. */
export function familyBases(entries: readonly TemplateEntry[]): string[] {
  const named = entries.flatMap((entry) => entry.manifest.loras?.hub?.baseModels ?? []);
  return [...new Set([...named, ...EXTRA_BASES])];
}

/** The tag of the model tree that lists the repos of `relation` to `base`. */
export const relationTag = (relation: (typeof FAMILY_RELATIONS)[number], base: string): string =>
  `base_model:${relation}:${base}`;
