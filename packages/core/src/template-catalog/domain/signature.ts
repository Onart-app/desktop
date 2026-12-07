/**
 * The architecture signature of a model file, read from its safetensors header alone: no tensor byte, no engine.
 * Two files of one family give the same `exact` whatever their quant, their prefix (a whole checkpoint or a bare diffusion file) or
 * their finetune; `names` is the looser, shape-blind twin.
 */
import { createHash } from 'node:crypto';

import { canonicalJson, catalogRoleKind, isRecord, isUrlVariant } from '@onart/contracts';

import { readSafetensorsHeader } from '../../loras/index.ts';
import { parseTemplateUrl } from './files.ts';

import type { FileSignature, LocalPart, TemplateEntry } from '@onart/contracts';
import type { SafetensorsHeader } from '../../loras/index.ts';

/**
 * The prefixes the engine looks for the diffusion model under (`unet_prefix_from_state_dict`): the one with the most keys wins when it
 * holds more than {@link PREFIX_MIN_KEYS}, else `model.`.
 */
const DIFFUSION_PREFIXES = ['model.diffusion_model.', 'model.model.', 'net.'] as const;
const FALLBACK_PREFIX = 'model.';
const PREFIX_MIN_KEYS = 5;

/**
 * The quant bookkeeping a key may end in: scales and layout records the engine's quantised layers carry (`ops.py`, `quant_ops.py`,
 * `utils.py`), which say how a weight is stored and not what the architecture is. The key `scaled_fp8` is one too.
 */
const QUANT_SUFFIXES = [
  '.comfy_quant',
  '.comfy_attention.config',
  '.weight_scale',
  '.weight_scale_2',
  '.input_scale',
  '.bias_scale',
  '.scale_weight',
  '.scale_input',
  '.pre_quant_scale',
  '.weight_s_rel',
  '.weight_s_channel',
  '.scaled_fp8',
] as const;

/** The key prefixes of a VAE and of the text encoders inside a whole checkpoint. */
const VAE_PREFIXES = ['first_stage_model.', 'vae.'] as const;
const ENCODER_PREFIXES = ['conditioner.embedders.', 'cond_stage_model.', 'text_encoders.'] as const;

/** What a file holds besides the diffusion weights: the VAE and the encoders (`whole`), neither (`bare`), or one of them (`half`). */
export type FileShape = 'whole' | 'bare' | 'half';

/** What a header says of its file: the architecture signature and the shape. */
export interface FileRead {
  readonly signature: FileSignature;
  readonly shape: FileShape;
  /** Set when the file holds one part of a model alone (a text encoder, a VAE, a ControlNet). */
  readonly part?: LocalPart;
  /** Set when the file is stored in a quant layout the engine has no loader for. */
  readonly foreign?: true;
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const startsWithAny = (key: string, prefixes: readonly string[]): boolean =>
  prefixes.some((prefix) => key.startsWith(prefix));

/** Whether a key is quant bookkeeping, not a weight of the architecture. */
const isBookkeeping = (key: string): boolean =>
  key === 'scaled_fp8' || QUANT_SUFFIXES.some((suffix) => key.endsWith(suffix));

/** The tensors of the diffusion part with the prefix removed, by the engine's own rule; every tensor when no key sits under the prefix. */
function diffusionPart(header: SafetensorsHeader): SafetensorsHeader['tensors'] {
  const counts = DIFFUSION_PREFIXES.map((prefix) => ({
    prefix,
    count: header.tensors.filter(({ key }) => key.startsWith(prefix)).length,
  }));
  const top = counts.reduce((best, one) => (one.count > best.count ? one : best));
  const prefix = top.count > PREFIX_MIN_KEYS ? top.prefix : FALLBACK_PREFIX;
  const under = header.tensors.filter(({ key }) => key.startsWith(prefix));
  return under.length === 0
    ? header.tensors
    : under.map(({ key, shape }) => ({ key: key.slice(prefix.length), shape }));
}

/** The `transformer` object of the header's `__metadata__.config` (the one field detection reads that can tell two models apart), if any. */
function transformerConfig(metadata: Readonly<Record<string, string>>): unknown {
  try {
    const config: unknown = metadata.config === undefined ? undefined : JSON.parse(metadata.config);
    return isRecord(config) ? config.transformer : undefined;
  } catch {
    // A config that is no JSON adds nothing to read: the engine would refuse it, the signature simply leaves it out.
    return undefined;
  }
}

/** The shape of a file by the keys it holds. */
function shapeOf(header: SafetensorsHeader): FileShape {
  const vae = header.tensors.some(({ key }) => startsWithAny(key, VAE_PREFIXES));
  const encoders = header.tensors.some(({ key }) => startsWithAny(key, ENCODER_PREFIXES));
  return vae && encoders ? 'whole' : vae || encoders ? 'half' : 'bare';
}

/** Key endings of quant layouts the engine has no loader for: bitsandbytes, GPTQ / AWQ, SVDQuant, MLX and torchao's flattened tensors. */
const FOREIGN_SUFFIXES = [
  '.SCB',
  '.absmax',
  '.quant_map',
  '.qweight',
  '.qzeros',
  '.wscales',
  '.smooth_factor',
  '.proj_down',
  '.scales',
  '.biases',
  '_weight_qdata',
  '_weight_scale',
  ':_data',
  ':_scale',
  ':qdata',
] as const;
/** A key of a bitsandbytes 4-bit weight carries its quantisation state in the name. */
const FOREIGN_INFIX = '.quant_state.';

/** The key prefixes of a ControlNet (it holds the hint blocks and the zero convolutions of a model it steers). */
const CONTROLNET_PREFIXES = [
  'controlnet_',
  'control_model.',
  'input_hint_block.',
  'zero_convs.',
  'controlnet.',
] as const;

/** The key prefixes of a VAE alone (the engine's and Diffusers' spellings), and of a text encoder alone (CLIP, T5, a language model). */
const VAE_ALONE = ['encoder.', 'decoder.', 'quant_conv.', 'post_quant_conv.', 'bn.'] as const;
const ENCODER_ALONE = [
  'text_model.',
  'text_projection',
  'logit_scale',
  'transformer.text_model.',
  'shared.weight',
  'encoder.block.',
  'encoder.final_layer_norm.',
  'encoder.embed_tokens.',
  'model.layers.',
  'model.embed_tokens.',
  'model.norm.',
  'model.language_model.',
  'model.visual.',
  'visual.',
  'lm_head.',
  'clip_l.',
  'clip_g.',
  't5xxl.',
] as const;

/** The one part of a model a file holds alone, by every key it has; `undefined` for a file with a model's own weights. */
function partOf(keys: readonly string[]): LocalPart | undefined {
  const every = (prefixes: readonly string[]): boolean =>
    keys.every((key) => startsWithAny(key, prefixes));
  if (keys.some((key) => startsWithAny(key, CONTROLNET_PREFIXES) || key.includes('.controlnet_'))) {
    return 'controlnet';
  }
  if (every(VAE_PREFIXES) || every(VAE_ALONE)) {
    return 'vae';
  }
  return every(ENCODER_PREFIXES) || every(ENCODER_ALONE) ? 'encoder' : undefined;
}

/** Whether the keys are a quant layout the engine has no loader for. */
const isForeign = (keys: readonly string[]): boolean =>
  keys.some(
    (key) => FOREIGN_SUFFIXES.some((suffix) => key.endsWith(suffix)) || key.includes(FOREIGN_INFIX),
  );

/**
 * Reads the signature and the shape of a model file from the parsed JSON of its safetensors header, and says when it is no model but a
 * part of one or a layout the engine cannot read. The diffusion part is taken by the engine's rule and the quant bookkeeping dropped;
 * `exact` hashes its sorted `key:shape` lines and the header's `__metadata__.config.transformer`, `names` its sorted keys.
 * @returns `undefined` when the JSON is no safetensors header, or nothing is left once the bookkeeping is dropped.
 */
export function readFileHeader(raw: unknown): FileRead | undefined {
  const header = readSafetensorsHeader(raw);
  if (header === undefined) {
    return undefined;
  }
  const tensors = diffusionPart(header)
    .filter(({ key }) => !isBookkeeping(key))
    .toSorted((a, b) => compare(a.key, b.key));
  if (tensors.length === 0) {
    return undefined;
  }
  const lines = tensors.map(({ key, shape }) => `${key}:${shape.join(',')}`);
  const config = transformerConfig(header.metadata);
  if (config !== undefined) {
    lines.push(`__metadata__.config.transformer:${canonicalJson(config)}`);
  }
  const keys = header.tensors.map(({ key }) => key).filter((key) => !isBookkeeping(key));
  const part = partOf(keys);
  return {
    signature: {
      exact: sha256(lines.join('\n')),
      names: sha256(tensors.map(({ key }) => key).join('\n')),
    },
    shape: shapeOf(header),
    ...(part === undefined ? {} : { part }),
    ...(isForeign(keys) ? { foreign: true as const } : {}),
  };
}

/** The file an entry's family is read from, on Hugging Face. */
export interface MainFile {
  readonly role: string;
  readonly repo: string;
  readonly revision: string;
  readonly path: string;
  readonly sha256: string;
}

/**
 * The role of an entry that holds its main weights: the one whose slot is the node the sampler's model comes from
 * (`bindings.model`), else the first diffusion or checkpoint role; `undefined` when the entry has none. The role a model of the user's
 * own swaps its file into.
 */
export function mainRoleOf(
  entry: Pick<TemplateEntry, 'manifest' | 'bindings'>,
): string | undefined {
  const { sources, catalog } = entry.manifest;
  const weights = Object.keys(sources ?? {}).filter((role) => {
    const kind = catalogRoleKind(catalog ?? {}, role);
    return kind === 'diffusion' || kind === 'checkpoint';
  });
  const node = entry.bindings.model?.node;
  return weights.find((name) => entry.bindings.files[name]?.node === node) ?? weights[0];
}

/**
 * The file an entry's family is read from: the default variant of its main role ({@link mainRoleOf}). `undefined` when the entry has no
 * such role, or its file is not on Hugging Face.
 */
export function mainFileOf(
  entry: Pick<TemplateEntry, 'manifest' | 'bindings'>,
): MainFile | undefined {
  const { sources } = entry.manifest;
  const role = mainRoleOf(entry);
  const source = role === undefined ? undefined : sources?.[role];
  const variant = source?.variants.find(({ id }) => id === source.default);
  if (role === undefined || variant === undefined || !isUrlVariant(variant)) {
    return undefined;
  }
  try {
    return { role, ...parseTemplateUrl(variant.url), sha256: variant.sha256 };
  } catch {
    // A URL off Hugging Face has no header to read by Range: the entry has no signature to give.
    return undefined;
  }
}
