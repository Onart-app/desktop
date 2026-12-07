import { TemplateEntrySchema } from '@onart/contracts';

import type { TemplateEntry } from '@onart/contracts';

const url = (path: string): string =>
  `https://huggingface.co/Owner/repo/resolve/${'a'.repeat(40)}/${path}`;

const variant = (id: string, path: string, digit: string) => ({
  id,
  label: id.toUpperCase(),
  url: url(path),
  bytes: 1000,
  sha256: digit.repeat(64),
  origin: 'official',
});

const SOURCES = {
  diffusion: {
    folder: 'diffusion_models',
    default: 'bf16',
    variants: [
      variant('bf16', 'm_bf16.safetensors', '1'),
      variant('int8', 'm_int8.safetensors', '2'),
    ],
  },
  vae: {
    folder: 'vae/Owner__repo',
    default: 'base',
    variants: [variant('base', 'ae.safetensors', '3')],
  },
};

const MANIFEST = {
  id: 'toy',
  version: '1.0.0',
  label: 'Toy',
  engine: 'comfy',
  license: { name: 'MIT', commercial: 'yes' },
  modes: { t2i: { label: 'Text to image' } },
  features: { negative: true, transparent: false, seed: true },
  limits: { minSide: 64, maxSide: 2048, multipleOf: 16 },
  defaults: { steps: 20, cfg: 5, sampler: 'euler', scheduler: 'normal' },
  profiles: {
    sketch: { longSide: 512, steps: 20 },
    standard: { longSide: 1024, steps: 20 },
    detail: { longSide: 2048, steps: 20 },
  },
  advanced: {
    steps: [1, 50],
    cfg: [1, 10, 0.5],
    sampler: ['euler', 'heun'],
    scheduler: ['normal', 'simple'],
  },
  sources: SOURCES,
  catalog: {
    source: 'template',
    template: {
      package: 'comfyui-workflow-templates',
      version: '0.11.82',
      name: 'toy',
      sha256: 'b'.repeat(64),
    },
    maker: 'Maker',
    description: 'A toy.',
    rank: 1,
    defaultsSource: 'template',
  },
};

const GRAPH = {
  '1': {
    class_type: 'UNETLoader',
    inputs: { unet_name: 'x.safetensors', weight_dtype: 'default' },
  },
  '2': { class_type: 'VAELoader', inputs: { vae_name: 'y.safetensors' } },
  '10': { class_type: 'CLIPTextEncode', inputs: { text: 'sample', clip: ['3', 0] } },
  '11': { class_type: 'CLIPTextEncode', inputs: { text: 'sample neg', clip: ['3', 0] } },
  '12': {
    class_type: 'KSampler',
    inputs: {
      model: ['20', 0],
      seed: 0,
      steps: 9,
      cfg: 3,
      sampler_name: 'heun',
      scheduler: 'simple',
      positive: ['10', 0],
      negative: ['11', 0],
      latent_image: ['13', 0],
      denoise: 1,
    },
  },
  '13': {
    class_type: 'EmptySD3LatentImage',
    inputs: { width: 512, height: 512, batch_size: 4 },
  },
  '14': { class_type: 'VAEDecode', inputs: { samples: ['12', 0], vae: ['2', 0] } },
  '15': { class_type: 'SaveImage', inputs: { images: ['14', 0], filename_prefix: 'sample' } },
  '20': {
    class_type: 'ModelSamplingFlux',
    inputs: { model: ['1', 0], max_shift: 1.15, base_shift: 0.5, width: 512, height: 512 },
  },
};

const BINDINGS = {
  output: '15',
  positive: { node: '10', input: 'text' },
  negative: { node: '11', input: 'text' },
  seed: { node: '12', input: 'seed' },
  steps: { node: '12', input: 'steps' },
  cfg: { node: '12', input: 'cfg' },
  sampler: { node: '12', input: 'sampler_name' },
  scheduler: { node: '12', input: 'scheduler' },
  size: [
    { node: '13', width: 'width', height: 'height', batch: 'batch_size' },
    { node: '20', width: 'width', height: 'height' },
  ],
  files: { diffusion: { node: '1', input: 'unet_name' }, vae: { node: '2', input: 'vae_name' } },
};

/**
 * A small hand-made entry that uses every binding shape: a negative, a second size target (a `ModelSamplingFlux` with a width and
 * a height), a batch, a role in a collision sub-folder and a role with two variants. Not an engine-valid graph; the unit tests of
 * the pure parts use it.
 */
export function toyEntry(): TemplateEntry {
  return TemplateEntrySchema.parse({
    manifest: MANIFEST,
    graph: GRAPH,
    bindings: BINDINGS,
    graphSha256: 'c'.repeat(64),
  });
}
