/**
 * The converter's allow-list: the node classes the importer's fixture keeps a spec for. A class joins the list
 * together with the rule that binds or folds through it (`bind.ts`, `fold.ts`). The run-time build holds a spec for every class the
 * engine has and does not use this list. {@link LOADERS} only names the roles the shipped entries keep: any other node binds
 * its files by the template's own `properties.models`.
 */
import { FOLDERS } from './fold.ts';

/** Loader classes → the role(s) of their files, with the input that names each file and the ComfyUI folder it lives in. */
export interface LoaderSlot {
  /** The input that holds the file name. */
  readonly input: string;
  /** The manifest role of that file: `textEncoder` for the first encoder slot, `textEncoder2…` for the next. */
  readonly role: string;
  /** The ComfyUI model folder (the first segment of the source folder). */
  readonly folder: string;
}

/** The supported loaders and their slots (DualCLIP / Quadruple: one role per slot). */
export const LOADERS: Readonly<Record<string, readonly LoaderSlot[]>> = {
  UNETLoader: [{ input: 'unet_name', role: 'diffusion', folder: 'diffusion_models' }],
  CheckpointLoaderSimple: [{ input: 'ckpt_name', role: 'checkpoint', folder: 'checkpoints' }],
  CLIPLoader: [{ input: 'clip_name', role: 'textEncoder', folder: 'text_encoders' }],
  DualCLIPLoader: [
    { input: 'clip_name1', role: 'textEncoder', folder: 'text_encoders' },
    { input: 'clip_name2', role: 'textEncoder2', folder: 'text_encoders' },
  ],
  QuadrupleCLIPLoader: [
    { input: 'clip_name1', role: 'textEncoder', folder: 'text_encoders' },
    { input: 'clip_name2', role: 'textEncoder2', folder: 'text_encoders' },
    { input: 'clip_name3', role: 'textEncoder3', folder: 'text_encoders' },
    { input: 'clip_name4', role: 'textEncoder4', folder: 'text_encoders' },
  ],
  VAELoader: [{ input: 'vae_name', role: 'vae', folder: 'vae' }],
};

/** The role of the files a ComfyUI folder holds, for a file the template names on a node outside {@link LOADERS}. */
const FOLDER_ROLES: Readonly<Record<string, string>> = {
  diffusion_models: 'diffusion',
  unet: 'diffusion',
  checkpoints: 'checkpoint',
  text_encoders: 'textEncoder',
  clip: 'textEncoder',
  vae: 'vae',
  loras: 'lora',
};

/** The role for a file in `folder`: the common one, else the folder's name in camel case (`model_patches` → `modelPatches`). */
export const roleOfFolder = (folder: string): string =>
  FOLDER_ROLES[folder] ??
  folder.replace(/[^A-Za-z0-9]+(.)?/g, (_, next: string | undefined) => next?.toUpperCase() ?? '');

/** The sampler classes: the bound path goes through exactly one of them. */
export const SAMPLERS = [
  'KSampler',
  'KSamplerAdvanced',
  'SamplerCustom',
  'SamplerCustomAdvanced',
] as const;

/**
 * Nodes whose parameters are bound or read: text, latents, schedulers, guiders and the guidance; and the template's own LoRA
 * (`LoraLoaderModelOnly`), whose file is bound by the role of its folder and which runs after the studio's chain.
 */
const BOUND = [
  'CLIPTextEncode',
  'RandomNoise',
  'BasicScheduler',
  'BetaSamplingScheduler',
  'LoraLoaderModelOnly',
  'SDTurboScheduler',
  'KSamplerSelect',
  'ManualSigmas',
  'CFGGuider',
  'DualCFGGuider',
  'BasicGuider',
  'FluxGuidance',
  'Flux2Scheduler',
  'CLIPTextEncodeFlux',
  'TextEncodeQwenImage21',
];

/** Nodes the converter evaluates when it can: the switch and the calculators of `fold.ts`. */
const FOLDED = ['ComfySwitchNode', ...Object.keys(FOLDERS)];

/** Neutral fixed-value nodes: their values are copied into the graph and never exposed. */
const NEUTRAL = [
  'VAEDecode',
  'ConditioningZeroOut',
  'ModelSamplingAuraFlow',
  'ModelSamplingSD3',
  'ModelSamplingFlux',
  'CFGNorm',
  'QwenImage21Cache',
  'T5TokenizerOptions',
  'ChromaRadianceOptions',
];

/** The preview node: an output that only shows a picture. */
export const PREVIEW_IMAGE = 'PreviewImage';

/** The output classes (the one image the job returns). */
export const OUTPUTS = ['SaveImage', PREVIEW_IMAGE];

/** The save node with a choice of file formats: converted to `SaveImage`, since a job takes one PNG. */
export const SAVE_ADVANCED = 'SaveImageAdvanced';

/** `Empty*Latent*` classes: the latent that sets the size. */
export const isEmptyLatent = (cls: string): boolean => /^Empty.*Latent/.test(cls);

/** Whether a class is on the allow-list. */
const isAllowed = (cls: string): boolean =>
  cls in LOADERS ||
  (SAMPLERS as readonly string[]).includes(cls) ||
  BOUND.includes(cls) ||
  NEUTRAL.includes(cls) ||
  FOLDED.includes(cls) ||
  OUTPUTS.includes(cls) ||
  isEmptyLatent(cls);

/** Every class the fixture keeps a spec for: the allow-list plus every `Empty*Latent*` class the engine has. */
export const specClasses = (classes: readonly string[]): string[] =>
  classes.filter((cls) => isAllowed(cls));
