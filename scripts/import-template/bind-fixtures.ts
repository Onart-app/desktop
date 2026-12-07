/**
 * Test support of the binder tests: converted graphs written as `[class, inputs]` rows with the models per node, and the two
 * stock graphs the tests change a node of — a `KSampler` path (`classic`) and a custom-sampler path (`advanced`).
 */
import { bindGraph, convertWorkflow } from '../../packages/core/src/template-catalog/index.ts';
import { loadFixture } from './testing.ts';

import type { ComfyGraph, ObjectInfoFixture } from '../../packages/contracts/src/index.ts';
import type {
  Converted,
  ModelRef,
  UiWorkflow,
} from '../../packages/core/src/template-catalog/index.ts';

/** The engine's node list, as far as the binder reads it. */
export type NodeSpecs = ObjectInfoFixture['specs'];

/** The inputs of one test node: values and `[node, output]` links. */
export type Inputs = Record<string, string | number | boolean | readonly [string, number]>;

/** A converted workflow built straight from `[class, inputs]` rows, with the models per node id. */
export function converted(
  rows: Record<string, readonly [string, Inputs]>,
  models: Record<string, readonly ModelRef[]> = {},
): { graph: ComfyGraph; models: Record<string, readonly ModelRef[]> } {
  const graph: ComfyGraph = Object.fromEntries(
    Object.entries(rows).map(([id, [class_type, inputs]]) => [id, { class_type, inputs }]),
  );
  return { graph, models };
}

/** A model a loader names, on a made-up repo. */
export const ref = (name: string, directory: string): ModelRef => ({
  name,
  directory,
  url: `https://huggingface.co/o/r/resolve/main/${name}`,
});

/** The bound graph, or an error naming the refusal; `specs` is the engine's node list when the binder should read shapes from it. */
export function bound(value: Converted, specs?: NodeSpecs) {
  const result = bindGraph(value, specs);
  if (!result.ok) {
    throw new Error(result.refusals.map((r) => `${r.code}: ${r.message}`).join('; '));
  }
  return result.value;
}

/** `bound`, or the code of the binder's refusal. */
export const code = (value: Converted, specs?: NodeSpecs): string => {
  const result = bindGraph(value, specs);
  return result.ok ? 'bound' : (result.refusals[0]?.code ?? '?');
};

/** A UI workflow converted by the converter. */
export function fromUi(ui: UiWorkflow): Converted {
  const result = convertWorkflow(ui, loadFixture());
  if (!result.ok) {
    throw new Error('converter refused');
  }
  return result.value;
}

/** The KSampler path of a decoded SDXL-like graph, with the pieces tests replace. */
export const classic = (
  over: Record<string, readonly [string, Inputs]> = {},
): ReturnType<typeof converted> =>
  converted(
    {
      '1': ['CheckpointLoaderSimple', { ckpt_name: 'base.safetensors' }],
      '2': ['CLIPTextEncode', { text: 'pos', clip: ['1', 1] }],
      '3': ['CLIPTextEncode', { text: 'neg', clip: ['1', 1] }],
      '4': [
        'KSampler',
        {
          model: ['1', 0],
          seed: 1,
          steps: 20,
          cfg: 5,
          sampler_name: 'euler',
          scheduler: 'normal',
          positive: ['2', 0],
          negative: ['3', 0],
          latent_image: ['5', 0],
          denoise: 1,
        },
      ],
      '5': ['EmptyLatentImage', { width: 512, height: 640, batch_size: 1 }],
      '6': ['VAEDecode', { samples: ['4', 0], vae: ['1', 2] }],
      '7': ['SaveImage', { images: ['6', 0], filename_prefix: 'x' }],
      ...over,
    },
    { '1': [ref('base.safetensors', 'checkpoints')] },
  );

/** SamplerCustomAdvanced with a guider; `guider` is the guider node's row. */
export function advanced(
  guider: readonly [string, Inputs],
  more: Record<string, readonly [string, Inputs]> = {},
): ReturnType<typeof converted> {
  return converted(
    {
      '1': ['UNETLoader', { unet_name: 'unet.safetensors', weight_dtype: 'default' }],
      '2': ['CLIPLoader', { clip_name: 'te.safetensors', type: 'x', device: 'default' }],
      '3': ['VAELoader', { vae_name: 'ae.safetensors' }],
      '10': ['CLIPTextEncode', { text: 'pos', clip: ['2', 0] }],
      '11': ['CLIPTextEncode', { text: 'neg', clip: ['2', 0] }],
      '12': guider,
      '13': ['RandomNoise', { noise_seed: 7 }],
      '14': ['KSamplerSelect', { sampler_name: 'euler' }],
      '15': ['BasicScheduler', { model: ['1', 0], scheduler: 'simple', steps: 30, denoise: 1 }],
      '16': ['EmptySD3LatentImage', { width: 1280, height: 768, batch_size: 1 }],
      '17': [
        'SamplerCustomAdvanced',
        {
          noise: ['13', 0],
          guider: ['12', 0],
          sampler: ['14', 0],
          sigmas: ['15', 0],
          latent_image: ['16', 0],
        },
      ],
      '18': ['VAEDecode', { samples: ['17', 0], vae: ['3', 0] }],
      '19': ['SaveImage', { images: ['18', 0], filename_prefix: 'x' }],
      ...more,
    },
    {
      '1': [ref('unet.safetensors', 'diffusion_models')],
      '2': [ref('te.safetensors', 'text_encoders')],
      '3': [ref('ae.safetensors', 'vae')],
    },
  );
}
