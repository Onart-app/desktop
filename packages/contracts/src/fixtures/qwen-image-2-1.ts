/**
 * The `loras` block of {@link qwenImage21Manifest} (32 blocks, in-dim 4096; Krea 2 and FLUX.2 markers forbidden).
 * Core's fake adapter builds its own on it, so the patterns exist once.
 */
export const qwenImage21Loras = {
  max: 4,
  strength: { min: -2, max: 2, step: 0.05, default: 1 },
  match: {
    keys: [
      String.raw`^transformer_blocks\.\d+\.attn\.to_q\.`,
      String.raw`^transformer_blocks\.\d+\.(img|txt)_mlp\.`,
    ],
    forbidKeys: [
      String.raw`\.attn\.to_gate\.`,
      String.raw`^text_fusion\.`,
      String.raw`^single_blocks\.`,
    ],
    blocks: 32,
    inDim: {
      key: String.raw`^transformer_blocks\.\d+\.attn\.to_q\.(lora_A|lora_down|lora\.down)\.`,
      dim: 4096,
    },
    metadata: {
      ss_base_model_version: ['qwen_image_2'],
      base_model: ['Qwen/Qwen-Image-2.1'],
    },
  },
  hub: { baseModels: ['Qwen/Qwen-Image-2.1'] },
};

/**
 * The Qwen-Image 2.1 manifest with its `sources` (the
 * seven variants, as the adapter's `manifest.json` pins them), plus a realistic `loras`
 * block (32 blocks, in-dim 4096; Krea 2 and FLUX.2 markers forbidden). Typed
 * `unknown` on purpose: tests parse it like a `manifest.json` read from disk.
 */
export const qwenImage21Manifest: unknown = {
  id: 'qwen-image-2.1',
  version: '1.0.0',
  label: 'Qwen-Image 2.1',
  engine: 'comfy',
  license: { name: 'Qwen Research License', commercial: 'no' },
  modes: {
    t2i: {},
    edit: { refs: { min: 1, max: 10 }, size: 'firstRef', grid: 32 },
    ref: { refs: { min: 1, max: 10 } },
    img2img: { strength: 0.65 },
  },
  features: { negative: 'cfg>1', transparent: 'prompt', seed: true },
  limits: { minSide: 256, maxSide: 2048, multipleOf: 16 },
  defaults: {
    steps: 25,
    cfg: 1,
    cfgWithNegative: 2.5,
    sampler: 'euler',
    scheduler: 'simple',
  },
  profiles: {
    sketch: { longSide: 768, steps: 20 },
    standard: { longSide: 1024, steps: 25 },
    detail: { longSide: 2048, steps: 36 },
  },
  refine: { to: 'detail', strategy: 'img2img' },
  dialect: {
    transparent: {
      prefix: 'This is an RGBA image with transparency. ',
      suffix: ' The image has alpha channel and the background is transparent.',
    },
  },
  advanced: { steps: [1, 60], cfg: [0, 6, 0.1] },
  sources: {
    diffusion: {
      folder: 'diffusion_models',
      default: 'int8_convrot',
      variants: [
        {
          id: 'bf16',
          label: 'BF16',
          url: 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/a8342359c61979b06a8dafb1a47991fe1f30e994/diffusion_models/qwen_image_2.1_bf16.safetensors',
          bytes: 14230280616,
          sha256: '89f4158d066cc33906a199fca85634f766892dd78f49b6698dabf187ac86c4bc',
          origin: 'official',
        },
        {
          id: 'int8_convrot',
          label: 'INT8',
          url: 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/a8342359c61979b06a8dafb1a47991fe1f30e994/diffusion_models/qwen_image_2.1_int8_convrot.safetensors',
          bytes: 7256783064,
          sha256: 'cb74113cb03faecd79611b01fd7fd642f0aa60d6f0b95086abee214d75eaa57d',
          origin: 'official',
        },
        {
          id: 'int4_convrot',
          label: 'INT4',
          url: 'https://huggingface.co/toxicdog/Qwen-Image-2.1-INT4ConvRot-ComfyUI/resolve/24bc7ee4fa04a19a013df8d53f66d22f6e61dc0c/diffusion_models/qwen_image_2.1_int4_convrot.safetensors',
          bytes: 3666512184,
          sha256: '5ce705297dbeaeb68e50ed36b4e0883cab16ccea4ab148e0e19b5ee7f2d9f061',
          origin: 'community',
        },
      ],
    },
    textEncoder: {
      folder: 'text_encoders',
      default: 'int8_convrot',
      variants: [
        {
          id: 'bf16',
          label: 'BF16',
          url: 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/a8342359c61979b06a8dafb1a47991fe1f30e994/text_encoders/qwen3vl_8b_bf16.safetensors',
          bytes: 17534334616,
          sha256: '68bdc82bc1b66851162ae656225e7e2068166b603db19bd5d5a3b90eb12669a9',
          origin: 'official',
        },
        {
          id: 'int8_convrot',
          label: 'INT8',
          url: 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/a8342359c61979b06a8dafb1a47991fe1f30e994/text_encoders/qwen3vl_8b_int8_convrot.safetensors',
          bytes: 9350798360,
          sha256: '8bfd0f6e12abf2d2d697ecc888e5e90b0d6741d6708f05799f53afa560452e8f',
          origin: 'official',
        },
        {
          id: 'w4a8',
          label: 'W4A8',
          url: 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/a8342359c61979b06a8dafb1a47991fe1f30e994/text_encoders/qwen3vl_8b_w4a8.safetensors',
          bytes: 6312105364,
          sha256: '7754425e55e7bea2bfde4dde59a4cc236cb44e5ee9c215ea66ef8d47012824eb',
          origin: 'official',
        },
      ],
    },
    vae: {
      folder: 'vae',
      default: 'bf16',
      variants: [
        {
          id: 'bf16',
          label: 'BF16',
          url: 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/a8342359c61979b06a8dafb1a47991fe1f30e994/vae/qwen_image_2.1_vae_bf16.safetensors',
          bytes: 675509688,
          sha256: 'bb21f7473051e1ac368515dd3f2e15cd44d7a11748ee8823e1ddca3e4876b7c9',
          origin: 'official',
        },
      ],
    },
  },
  loras: qwenImage21Loras,
};
