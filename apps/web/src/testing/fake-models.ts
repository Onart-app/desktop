import { ModelInfoSchema } from '@onart/contracts';

import type {
  FitTier,
  ModelFileInfo,
  ModelFileState,
  ModelInfo,
  ModelTargetFiles,
} from '@onart/contracts';

/** Qwen-Image 2.1 as `models.list` describes it (values of its manifest): modes `t2i`, `edit`, `ref`, `img2img`; the studio's default model. */
export const qwenInfo = (): ModelInfo =>
  ModelInfoSchema.parse({
    id: 'qwen-image-2.1',
    default: true,
    name: 'Qwen-Image 2.1',
    engine: 'comfy',
    modes: [
      { name: 't2i', label: 'Text to image', inputs: { refs: null, init: false, mask: false } },
      {
        name: 'edit',
        label: 'Edit',
        inputs: { refs: { min: 1, max: 10 }, init: false, mask: false, size: 'firstRef' },
      },
      {
        name: 'ref',
        label: 'References',
        inputs: { refs: { min: 1, max: 10 }, init: false, mask: false },
      },
      {
        name: 'img2img',
        label: 'Image to image',
        inputs: { refs: null, init: true, mask: false, strength: 0.65 },
      },
    ],
    profiles: [
      { name: 'sketch', label: 'Ескіз', longSide: 768, steps: 20, cfg: 1, cfgWithNegative: 2.5 },
      {
        name: 'standard',
        label: 'Стандарт',
        longSide: 1024,
        steps: 25,
        cfg: 1,
        cfgWithNegative: 2.5,
        default: true,
      },
      { name: 'detail', label: 'Деталь', longSide: 2048, steps: 36, cfg: 1, cfgWithNegative: 2.5 },
    ],
    aspects: ['16:9', '4:3', '1:1', '3:4', '9:16'],
    steps: { min: 1, max: 60 },
    cfg: { min: 0, max: 6, step: 0.1 },
    samplers: ['euler', 'euler_ancestral', 'heun'],
    schedulers: ['simple', 'normal', 'karras'],
    limits: { minSide: 256, maxSide: 2048 },
    supports: { loras: true, negative: true, transparent: true },
  });

/** The stub model: other mode names (`pattern`, `remix`, `tint`), an extra aspect and no sampler choice. */
export const stubInfo = (): ModelInfo =>
  ModelInfoSchema.parse({
    id: 'stub',
    name: 'Stub (no GPU)',
    engine: 'stub',
    modes: [
      { name: 'pattern', label: 'Pattern', inputs: { refs: null, init: false, mask: false } },
      {
        name: 'remix',
        label: 'Remix',
        inputs: { refs: { min: 1, max: 3 }, init: false, mask: false, size: 'firstRef' },
      },
      { name: 'tint', label: 'Tint', inputs: { refs: null, init: true, mask: false } },
    ],
    profiles: [
      { name: 'sketch', label: 'Sketch', longSide: 256, steps: 3, cfg: 3, cfgWithNegative: 3 },
      {
        name: 'standard',
        label: 'Standard',
        longSide: 512,
        steps: 6,
        cfg: 3,
        cfgWithNegative: 3,
        default: true,
      },
      { name: 'detail', label: 'Detail', longSide: 1024, steps: 10, cfg: 3, cfgWithNegative: 3 },
      { name: 'tiny', label: 'Tiny', longSide: 64, steps: 1, cfg: 3, cfgWithNegative: 3 },
    ],
    aspects: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
    steps: { min: 1, max: 20 },
    cfg: { min: 1, max: 8, step: 0.5 },
    samplers: [],
    schedulers: [],
    limits: { minSide: 64, maxSide: 1024 },
    supports: { loras: true, negative: true, transparent: false },
  });

/** `info` with the stub's `guided` mode: one required picture of its own, `control` (found by its inputs, never its name). */
export function withGuidedMode(info: ModelInfo): ModelInfo {
  return {
    ...info,
    modes: [
      ...info.modes,
      {
        name: 'guided',
        label: 'Guided',
        inputs: {
          refs: null,
          init: false,
          mask: false,
          images: [{ name: 'control', min: 1, max: 1 }],
        },
      },
    ],
  };
}

/**
 * `info` with a mode that declares its own shape: a style picture is all it needs (`prompt: 'optional'`), it has only the knob `shift`
 * of the two the model has, and no place for LoRAs.
 */
export function withStyleMode(info: ModelInfo): ModelInfo {
  return {
    ...info,
    knobs: [
      {
        name: 'shift',
        kind: 'number',
        default: 3,
        recommended: 3,
        min: 0,
        max: 100,
        step: 0.5,
        track: [0, 10],
      },
      {
        name: 'grain',
        kind: 'number',
        default: 0.25,
        recommended: 0.25,
        min: 0,
        max: 1,
        step: 0.05,
        track: [0, 1],
      },
    ],
    modes: [
      ...info.modes,
      {
        name: 'restyle',
        label: 'Restyle',
        prompt: 'optional',
        knobs: ['shift'],
        loras: false,
        inputs: {
          refs: null,
          init: false,
          mask: false,
          images: [{ name: 'style', min: 1, max: 1 }],
        },
      },
    ],
  };
}

/** `info` with a mode that repaints an area: an init image, a mask and up to nine references (found by its inputs, never its name). */
export function withAreaMode(info: ModelInfo): ModelInfo {
  return {
    ...info,
    modes: [
      ...info.modes,
      {
        name: 'repaint',
        label: 'Repaint',
        inputs: { refs: { min: 0, max: 9 }, init: true, mask: true },
      },
    ],
  };
}

/** `info` whose edit mode takes up to `boxes` layout boxes (a model with no mask mode: the area editor offers «Рамки» alone). */
export function withBoxesMode(info: ModelInfo, boxes = 8): ModelInfo {
  return {
    ...info,
    modes: info.modes.map((mode) => (mode.name === 'edit' ? { ...mode, boxes } : mode)),
  };
}

/** `info` as `models.list` answers for a manifest that declares no size limits: no width and height sliders. */
export function withoutLimits(info: ModelInfo): ModelInfo {
  const copy = { ...info };
  delete copy.limits;
  return copy;
}

// ---- the model files «Моделі» lists ----

/** Bytes of `gib` binary gigabytes. */
export const gib = (value: number): number => Math.round(value * 1024 ** 3);

/** The id of the model with three roles (seven files: the quants of a role are variants). */
export const QWEN = 'qwen-image-2.1';
/** The variant ids of the fixture: the default (INT8) of the diffusion model and of the text encoder, the other quants, the VAE's only one. */
export const INT8 = 'int8_convrot';
export const BF16 = 'bf16';
export const INT4 = 'int4_convrot';
export const W4A8 = 'w4a8';
/** The model root a present file sits in. */
export const WRITABLE_ROOT = 'E:\\MyStudio\\data\\models';
/** Comfy Desktop's models folder: used where it is, never written. */
export const DESKTOP_ROOT = 'C:\\Users\\me\\Documents\\ComfyUI\\models';

/** What one quant of a role is among its variants (the manifest's facts). */
interface QuantSpec {
  id: string;
  label: string;
  name: string;
  size: number;
  default?: true;
  community?: true;
  cpu?: true;
  /** How the model fits the PC with this file chosen; absent = the studio does not say. */
  fit?: FitTier;
}

const file = (role: string, name: string, folder: string, size: number): ModelFileInfo => ({
  role,
  name,
  folder,
  bytes: gib(size),
  status: { state: 'missing' },
});

/** The files of a role with quants, in the manifest's order; `cpu` flags are as declared. */
const quants = (role: string, folder: string, specs: readonly QuantSpec[]): ModelFileInfo[] =>
  specs.map((spec) => ({
    ...file(role, spec.name, folder, spec.size),
    variant: {
      id: spec.id,
      label: spec.label,
      origin: spec.community === true ? 'community' : 'official',
      cpu: spec.cpu === true,
      default: spec.default === true,
      chosen: spec.default === true,
      ...(spec.fit === undefined ? {} : { fit: spec.fit }),
    },
  }));

/**
 * The studio's listing as a fresh machine would have it: Qwen-Image 2.1 with seven files — the diffusion model as BF16 (13,3GB,
 * not checked), INT8 (9,5GB, the default) and INT4 (3,4GB, community), the text encoder as BF16 (17,2GB), INT8 (6,4GB, the default)
 * and W4A8 (5,9GB), and the VAE (0,2GB) — so the chosen files add up to 16,1GB; «Збільшення» with one file of 0,06GB
 * (shown as «0,1GB») and «Вирізання фону» with one of 0,3GB — everything missing. `cpu` marks the BF16 text encoder as one that loads on the
 * CPU (the manifest of a model that declares the switch).
 */
export const missingTargets = ({ cpu = true }: { cpu?: boolean } = {}): ModelTargetFiles[] => [
  {
    id: QWEN,
    kind: 'model',
    complete: false,
    files: [
      ...quants('diffusion', 'diffusion_models', [
        {
          id: BF16,
          label: 'BF16',
          name: 'qwen_image_bf16.safetensors',
          size: 13.3,
          fit: 'none',
        },
        {
          id: INT8,
          label: 'INT8',
          name: 'qwen_image_fp8.safetensors',
          size: 9.5,
          default: true,
          fit: 'full',
        },
        {
          id: INT4,
          label: 'INT4',
          name: 'qwen_image_int4.safetensors',
          size: 3.4,
          community: true,
          fit: 'partial',
        },
      ]),
      ...quants('textEncoder', 'text_encoders', [
        {
          id: BF16,
          label: 'BF16',
          name: 'qwen_2.5_vl_7b_bf16.safetensors',
          size: 17.2,
          ...(cpu ? { cpu: true as const } : {}),
        },
        {
          id: INT8,
          label: 'INT8',
          name: 'qwen_2.5_vl_7b_fp8.safetensors',
          size: 6.4,
          default: true,
        },
        {
          id: W4A8,
          label: 'W4A8',
          name: 'qwen_2.5_vl_7b_w4a8.safetensors',
          size: 5.9,
        },
      ]),
      ...quants('vae', 'vae', [
        { id: BF16, label: 'BF16', name: 'qwen_image_vae.safetensors', size: 0.2, default: true },
      ]),
    ],
  },
  {
    id: 'upscale-2048',
    kind: 'postprocess',
    complete: false,
    files: [file('upscale-2048', '4x_Remacri.pth', 'upscale_models', 0.06)],
  },
  {
    id: 'cutout',
    kind: 'postprocess',
    complete: false,
    files: [file('cutout', 'inspyrenet.safetensors', 'inspyrenet', 0.3)],
  },
];

/** A present file's state, in the writable root unless `root` says otherwise. */
export const presentIn = (
  name: string,
  folder: string,
  root: string = WRITABLE_ROOT,
  readOnly = false,
): ModelFileState => ({ state: 'present', root, readOnly, path: `${root}\\${folder}\\${name}` });

/**
 * The listing with every chosen file present: Qwen's default quants in Comfy Desktop's read-only root, the rest in ours; the quants
 * nobody chose are not on disk.
 */
export const presentTargets = (options: { cpu?: boolean } = {}): ModelTargetFiles[] =>
  missingTargets(options).map((target) => ({
    ...target,
    complete: true,
    files: target.files.map((one) => {
      if (one.variant?.default === false) {
        return one;
      }
      return {
        ...one,
        status:
          target.id === QWEN
            ? presentIn(one.name, one.folder, DESKTOP_ROOT, true)
            : presentIn(one.name, one.folder),
      };
    }),
  }));

/** `info` with a mode that takes up to three references: the panel then offers «У референси» to a gallery that uses this model. */
export function withReferences(info: ModelInfo): ModelInfo {
  return {
    ...info,
    modes: [
      ...info.modes,
      {
        name: 'ref',
        label: 'Reference',
        inputs: { refs: { min: 1, max: 3 }, init: false, mask: false },
      },
    ],
  };
}

/**
 * A built catalog entry as `models.list` describes it: the modes its graph's anchors allow and no mode that takes references, so a
 * picture is only ever its start image (`img2img`, at the strength a run measured) or the base of an area (`inpaint`).
 */
export const builtEntryInfo = (): ModelInfo => {
  const info = { ...qwenInfo(), id: 'flux1-dev', name: 'FLUX.1 Dev' };
  delete info.default;
  return {
    ...info,
    modes: [
      { name: 't2i', label: 'Text to image', inputs: { refs: null, init: false, mask: false } },
      {
        name: 'img2img',
        label: 'Image to image',
        inputs: { refs: null, init: true, mask: false, strength: 0.65 },
      },
      {
        name: 'inpaint',
        label: 'Edit an area',
        inputs: { refs: null, init: true, mask: true, size: 'init' },
      },
    ],
  };
};
