import type { Manifest } from '@onart/contracts';

/**
 * The reviewed row of Qwen-Image 2.1 (template `image_qwen_image_2_1_t2i`): what its card and its measured runs say and no template
 * does. Everything here only improves the entry the template builds — its graph, files and modes come from the template and the node
 * list — and each value is what the studio's first hand-written adapter for the model carried, so its frames keep their keys.
 */

/** The LoRA key map of the model: which files fit it, read from its own tensors. */
const LORAS: NonNullable<Manifest['loras']> = {
  max: 4,
  strength: { min: -2, max: 2, step: 0.05, default: 1 },
  match: {
    keys: [
      '^transformer_blocks\\.\\d+\\.attn\\.to_q\\.',
      '^transformer_blocks\\.\\d+\\.(img|txt)_mlp\\.',
    ],
    forbidKeys: ['\\.attn\\.to_gate\\.', '^text_fusion\\.', '^single_blocks\\.'],
    blocks: 32,
    inDim: {
      key: '^transformer_blocks\\.\\d+\\.attn\\.to_q\\.(lora_A|lora_down|lora\\.down)\\.',
      dim: 4096,
    },
    metadata: { ss_base_model_version: ['qwen_image_2'], base_model: ['Qwen/Qwen-Image-2.1'] },
  },
  hub: { baseModels: ['Qwen/Qwen-Image-2.1'] },
};

/** The community 4-bit quant of the diffusion model: a repack outside the template's repo. */
const INT4 = {
  id: 'int4_convrot',
  label: 'INT4',
  url: 'https://huggingface.co/toxicdog/Qwen-Image-2.1-INT4ConvRot-ComfyUI/resolve/24bc7ee4fa04a19a013df8d53f66d22f6e61dc0c/diffusion_models/qwen_image_2.1_int4_convrot.safetensors',
  bytes: 3666512184,
  sha256: '5ce705297dbeaeb68e50ed36b4e0883cab16ccea4ab148e0e19b5ee7f2d9f061',
  origin: 'community',
} as const;

/** What the base and its Turbo share: one architecture, one licence, one encoder and VAE, so the same sizes, picture slots and LoRA key map. */
const SHARED = {
  maker: 'Qwen',
  params: '7B',
  license: {
    name: 'Qwen Research License',
    commercial: 'no',
    note: 'Non-commercial (research or evaluation) use only; commercial use needs a licence from Qwen.',
    url: 'https://huggingface.co/Qwen/Qwen-Image-2.1/blob/main/LICENSE',
  },
  previewDecoder: 'taeqi2_1_decoder',
  // what the makers' presets reach: a 2752 × 1536 frame (16:9) is the longest side, 2400 × 1792 (4:3) the largest area; the Turbo's card
  // names the base's presets
  limits: { minSide: 256, maxSide: 2752, multipleOf: 16, maxPixels: 4_300_800 },
  maxPixelsSource: 'https://huggingface.co/Qwen/Qwen-Image-2.1',
  // the official sizes of the card beside the five presets (3:2 and 2:3)
  aspects: ['3:2', '2:3'],
  // the encoder takes 16 picture slots, the card names 10 references
  modes: {
    edit: { refs: { min: 1, max: 10 } },
    ref: { refs: { min: 1, max: 10 } },
    inpaint: { refs: { min: 0, max: 9 } },
  },
  dialect: {
    transparent: {
      prefix: 'This is an RGBA image with transparency. ',
      suffix: ' The image has alpha channel and the background is transparent.',
    },
  },
  loras: LORAS,
} as const;

/** The overlay row of the template. */
export const QWEN_IMAGE_21 = {
  ...SHARED,
  id: 'qwen-image-2.1',
  label: 'Qwen-Image 2.1',
  short: 'qwen21',
  card: 'Qwen/Qwen-Image-2.1',
  rank: 0,
  date: '2026-09-14',
  description:
    'Text to image, transparent (RGBA) images and editing with up to 10 references, in one compact model: 7B parameters in the visual generation component.',
  defaultsSource: 'card',
  advanced: { steps: [1, 60], cfg: [0, 6, 0.1], sampler: ['euler'], scheduler: ['simple'] },
  variants: {
    'qwen_image_2.1_int8_convrot.safetensors': { id: 'int8_convrot', label: 'INT8' },
    'qwen3vl_8b_int8_convrot.safetensors': { id: 'int8_convrot', label: 'INT8', cpu: true },
  },
  extraVariants: { diffusion: [INT4] },
  features: { negative: 'cfg>1', transparent: 'prompt', seed: true },
  cfgWithNegative: 2.5,
  profiles: {
    sketch: { label: 'Sketch', longSide: 768, steps: 12 },
    standard: { label: 'Standard', longSide: 1280, steps: 25 },
    // the largest area side inside the limits (2073), on the grid of 16
    detail: { label: 'Detail', longSide: 2064, steps: 38 },
  },
  refine: { to: 'detail', strategy: 'img2img' },
} as const;

/**
 * The overlay row of the Turbo template (`image_qwen_image_2_1_turbo_t2i`): the Turbo's own full weights beside the base's encoder
 * and VAE, 8 steps on the checkpoint's sigmas at cfg 1. Its id is the one the studio derives from the template's name, so an
 * entry the studio once built for it by itself is this row's older version.
 */
export const QWEN_IMAGE_21_TURBO = {
  ...SHARED,
  id: 'image-qwen-image-2-1-turbo-t2i',
  label: 'Qwen-Image 2.1 Turbo',
  short: 'qwen21t',
  card: 'Qwen/Qwen-Image-2.1-Turbo',
  rank: 5,
  date: '2026-10-09',
  description:
    'The accelerated Qwen-Image 2.1: text to image, transparent (RGBA) images and editing with up to 10 references in 8 steps at guidance 1.',
  defaultsSource: 'template',
  advanced: { steps: [8, 8], cfg: [1, 1, 0.1], sampler: ['euler'] },
  distilled: { steps: 8, source: 'https://huggingface.co/Qwen/Qwen-Image-2.1-Turbo' },
  variants: {
    'qwen_image_2.1_turbo_int8_convrot.safetensors': { id: 'int8_convrot', label: 'INT8' },
    'qwen3vl_8b_int8_convrot.safetensors': { id: 'int8_convrot', label: 'INT8', cpu: true },
  },
  features: { negative: false, transparent: 'prompt', seed: true },
  // the base's sizes; a distilled model runs its makers' count in all three
  profiles: {
    sketch: { label: 'Sketch', longSide: 768, steps: 8 },
    standard: { label: 'Standard', longSide: 1280, steps: 8 },
    detail: { label: 'Detail', longSide: 2064, steps: 8 },
  },
} as const;
