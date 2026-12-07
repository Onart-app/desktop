import { describe, expect, it } from 'vitest';

import { advanced, bound, classic, code, converted, ref } from './bind-fixtures.ts';

describe('the custom sampler path', () => {
  it('binds seed on RandomNoise, steps and scheduler on BasicScheduler, the sampler on KSamplerSelect and cfg on CFGGuider', () => {
    const { bindings, proposal } = bound(
      advanced([
        'CFGGuider',
        { model: ['1', 0], positive: ['10', 0], negative: ['11', 0], cfg: 6 },
      ]),
    );
    expect(bindings).toMatchObject({
      positive: { node: '10', input: 'text' },
      negative: { node: '11', input: 'text' },
      seed: { node: '13', input: 'noise_seed' },
      steps: { node: '15', input: 'steps' },
      cfg: { node: '12', input: 'cfg' },
      sampler: { node: '14', input: 'sampler_name' },
      scheduler: { node: '15', input: 'scheduler' },
      files: {
        diffusion: { node: '1', input: 'unet_name' },
        textEncoder: { node: '2', input: 'clip_name' },
        vae: { node: '3', input: 'vae_name' },
      },
    });
    expect(proposal).toMatchObject({
      steps: 30,
      cfg: 6,
      sampler: 'euler',
      scheduler: 'simple',
      width: 1280,
      height: 768,
    });
  });

  it('binds no seed when the noise holds none (DisableNoise), so the model takes no seed', () => {
    const { bindings } = bound(
      advanced(
        ['CFGGuider', { model: ['1', 0], positive: ['10', 0], negative: ['11', 0], cfg: 6 }],
        { '13': ['DisableNoise', {}] },
      ),
    );
    expect(bindings.seed).toBeUndefined();
    expect(bindings.steps).toEqual({ node: '15', input: 'steps' });
  });

  it('binds DualCFGGuider: cfg is cfg_conds, the positive is cond1, cfg_cond2_negative stays fixed', () => {
    const { bindings, graph } = bound(
      advanced([
        'DualCFGGuider',
        {
          model: ['1', 0],
          cond1: ['10', 0],
          cond2: ['11', 0],
          negative: ['11', 0],
          cfg_conds: 5,
          cfg_cond2_negative: 2,
          style: 'regular',
        },
      ]),
    );
    expect(bindings.cfg).toEqual({ node: '12', input: 'cfg_conds' });
    expect(bindings.positive).toEqual({ node: '10', input: 'text' });
    expect(bindings.negative).toEqual({ node: '11', input: 'text' });
    expect(graph['12']?.inputs.cfg_cond2_negative).toBe(2);
  });

  it('binds SamplerCustom with SDTurboScheduler: no scheduler name, cfg and the seed on the node', () => {
    const value = converted(
      {
        '1': ['CheckpointLoaderSimple', { ckpt_name: 'turbo.safetensors' }],
        '2': ['CLIPTextEncode', { text: 'pos', clip: ['1', 1] }],
        '3': ['CLIPTextEncode', { text: 'neg', clip: ['1', 1] }],
        '4': ['KSamplerSelect', { sampler_name: 'euler_ancestral' }],
        '5': ['SDTurboScheduler', { model: ['1', 0], steps: 1, denoise: 1 }],
        '6': ['EmptyLatentImage', { width: 512, height: 512, batch_size: 1 }],
        '7': [
          'SamplerCustom',
          {
            model: ['1', 0],
            add_noise: true,
            noise_seed: 0,
            cfg: 1,
            positive: ['2', 0],
            negative: ['3', 0],
            sampler: ['4', 0],
            sigmas: ['5', 0],
            latent_image: ['6', 0],
          },
        ],
        '8': ['VAEDecode', { samples: ['7', 0], vae: ['1', 2] }],
        '9': ['SaveImage', { images: ['8', 0], filename_prefix: 'x' }],
      },
      { '1': [ref('turbo.safetensors', 'checkpoints')] },
    );
    const { bindings, proposal } = bound(value);
    expect(bindings.seed).toEqual({ node: '7', input: 'noise_seed' });
    expect(bindings.cfg).toEqual({ node: '7', input: 'cfg' });
    expect(bindings.steps).toEqual({ node: '5', input: 'steps' });
    expect(bindings.scheduler).toBeUndefined();
    expect(proposal.scheduler).toBeUndefined();
  });

  it('binds a guider of any class by the inputs it holds, and refuses one that reads no conditioning', () => {
    const perp = bound(
      advanced([
        'PerpNegGuider',
        { model: ['1', 0], positive: ['10', 0], negative: ['11', 0], cfg: 4, neg_scale: 1 },
      ]),
    );
    expect(perp.bindings.cfg).toEqual({ node: '12', input: 'cfg' });
    expect(perp.bindings.negative).toEqual({ node: '11', input: 'text' });
    expect(code(advanced(['PerpNegGuider', { model: ['1', 0], cfg: 4 }]))).toBe('wrong-upstream');
  });

  it('binds BasicGuider: the prompt through FluxGuidance, no negative, the guidance as cfg', () => {
    const { bindings, proposal } = bound(
      advanced(['BasicGuider', { model: ['1', 0], conditioning: ['20', 0] }], {
        '20': ['FluxGuidance', { conditioning: ['10', 0], guidance: 3.5 }],
      }),
    );
    expect(bindings.positive).toEqual({ node: '10', input: 'text' });
    expect(bindings.negative).toBeUndefined();
    expect(bindings.cfg).toEqual({ node: '20', input: 'guidance' });
    expect(proposal.cfg).toBe(3.5);
    const plain = bound(advanced(['BasicGuider', { model: ['1', 0], conditioning: ['10', 0] }]));
    expect(plain.bindings.cfg).toBeUndefined();
  });

  it('binds Flux2Scheduler: steps on it, no scheduler name, its width and height follow the size', () => {
    const { bindings } = bound(
      advanced(
        ['CFGGuider', { model: ['1', 0], positive: ['10', 0], negative: ['11', 0], cfg: 4 }],
        {
          '15': ['Flux2Scheduler', { steps: 20, width: 1024, height: 1024 }],
        },
      ),
    );
    expect(bindings.steps).toEqual({ node: '15', input: 'steps' });
    expect(bindings.scheduler).toBeUndefined();
    expect(bindings.size.map((one) => one.node)).toEqual(['16', '15']);
  });
});

describe('the files a node names besides the loaders', () => {
  it('binds the LoRAs of the chain in the lora role from the template, numbered when repeated, with the folder the template gives', () => {
    const value = advanced(
      ['CFGGuider', { model: ['21', 0], positive: ['10', 0], negative: ['11', 0], cfg: 4 }],
      {
        '20': [
          'LoraLoaderModelOnly',
          { model: ['1', 0], lora_name: 'a.safetensors', strength_model: 1 },
        ],
        '21': [
          'LoraLoaderModelOnly',
          { model: ['20', 0], lora_name: 'b.safetensors', strength_model: 1 },
        ],
      },
    );
    const { bindings, files } = bound({
      ...value,
      models: {
        ...value.models,
        '20': [ref('a.safetensors', 'loras')],
        '21': [ref('b.safetensors', 'loras')],
      },
    });
    expect(bindings.files).toMatchObject({
      lora: { node: '20', input: 'lora_name' },
      lora2: { node: '21', input: 'lora_name' },
    });
    expect(files.filter((one) => one.role.startsWith('lora')).map((one) => one.directory)).toEqual([
      'loras',
      'loras',
    ]);
    expect(bindings.model).toEqual({ node: '1', output: 0 });
  });
});

describe('the encoder and the sampler chain', () => {
  it('writes the prompt of CLIPTextEncodeFlux into its T5 text', () => {
    const { bindings } = bound(
      classic({
        '2': [
          'CLIPTextEncodeFlux',
          { clip: ['1', 1], clip_l: 'short', t5xxl: 'long', guidance: 3.5 },
        ],
      }),
    );
    expect(bindings.positive).toEqual({ node: '2', input: 't5xxl' });
    expect(bindings.positiveAlso).toEqual([{ node: '2', input: 'clip_l' }]);
  });

  it('gives the refiner sampler its own encoders the same prompt and negative, and none twice', () => {
    const chain = classic({
      '4': [
        'KSamplerAdvanced',
        {
          model: ['1', 0],
          add_noise: 'enable',
          noise_seed: 1,
          steps: 25,
          cfg: 8,
          sampler_name: 'euler',
          scheduler: 'normal',
          positive: ['2', 0],
          negative: ['3', 0],
          latent_image: ['5', 0],
        },
      ],
      '8': [
        'KSamplerAdvanced',
        {
          model: ['1', 0],
          add_noise: 'disable',
          noise_seed: 0,
          steps: 25,
          cfg: 8,
          sampler_name: 'euler',
          scheduler: 'normal',
          positive: ['31', 0],
          negative: ['32', 0],
          latent_image: ['4', 0],
        },
      ],
      '31': ['CLIPTextEncode', { text: 'refiner pos', clip: ['1', 1] }],
      '32': ['CLIPTextEncode', { text: 'refiner neg', clip: ['1', 1] }],
      '6': ['VAEDecode', { samples: ['8', 0], vae: ['1', 2] }],
    });
    const { bindings } = bound(chain);
    expect(bindings.positiveAlso).toEqual([{ node: '31', input: 'text' }]);
    expect(bindings.negativeAlso).toEqual([{ node: '32', input: 'text' }]);
  });

  it('writes the prompt where the template types it when string nodes feed the encoder through a text generator', () => {
    const { bindings } = bound(
      classic({
        '2': ['CLIPTextEncode', { text: ['9', 0], clip: ['1', 1] }],
        '9': ['TextGenerate', { clip: ['1', 1], prompt: ['8', 0], max_length: 512 }],
        '8': ['StringReplace', { string: ['70', 0], find: '{prompt}', replace: 'a cat' }],
        '70': [
          'StringConcatenate',
          { string_a: 'You write prompts. ', string_b: 'x', delimiter: '' },
        ],
      }),
    );
    expect(bindings.positive).toEqual({ node: '70', input: 'string_b' });
  });

  it('binds the sampler fed by the empty latent when a refiner sampler follows it, with a numbered role for its checkpoint', () => {
    const refiner = classic({
      '4': [
        'KSamplerAdvanced',
        {
          model: ['1', 0],
          add_noise: 'enable',
          noise_seed: 1,
          steps: 25,
          cfg: 8,
          sampler_name: 'euler',
          scheduler: 'normal',
          positive: ['2', 0],
          negative: ['3', 0],
          latent_image: ['5', 0],
          start_at_step: 0,
          end_at_step: 20,
          return_with_leftover_noise: 'enable',
        },
      ],
      '8': [
        'KSamplerAdvanced',
        {
          model: ['30', 0],
          add_noise: 'disable',
          noise_seed: 0,
          steps: 25,
          cfg: 8,
          sampler_name: 'euler',
          scheduler: 'normal',
          positive: ['2', 0],
          negative: ['3', 0],
          latent_image: ['4', 0],
          start_at_step: 20,
          end_at_step: 10000,
          return_with_leftover_noise: 'disable',
        },
      ],
      '30': ['CheckpointLoaderSimple', { ckpt_name: 'refiner.safetensors' }],
      '6': ['VAEDecode', { samples: ['8', 0], vae: ['1', 2] }],
    });
    refiner.models['30'] = [ref('refiner.safetensors', 'checkpoints')];
    const { bindings } = bound(refiner);
    expect(bindings.seed).toEqual({ node: '4', input: 'noise_seed' });
    expect(bindings.files).toEqual({
      checkpoint: { node: '1', input: 'ckpt_name' },
      checkpoint2: { node: '30', input: 'ckpt_name' },
    });
  });
});

describe('the guiders, schedules and files of newer models', () => {
  const ideogram = [
    'DualModelGuider',
    { model: ['1', 0], positive: ['10', 0], negative: ['11', 0], cfg: 7 },
  ] as const;

  it('binds the cfg of DualModelGuider, and the steps and size of Ideogram4Scheduler', () => {
    const { bindings } = bound(
      advanced(ideogram, {
        '15': ['Ideogram4Scheduler', { steps: 20, width: 1024, height: 1024, mu: 0, std: 1.75 }],
      }),
    );
    expect(bindings.cfg).toEqual({ node: '12', input: 'cfg' });
    expect(bindings.steps).toEqual({ node: '15', input: 'steps' });
    expect(bindings.scheduler).toBeUndefined();
    expect(bindings.size.map((one) => one.node)).toEqual(['16', '15']);
    expect(bindings.negative).toEqual({ node: '11', input: 'text' });
  });

  it('needs no file for the VAE the engine makes itself', () => {
    const graph = advanced(
      ['CFGGuider', { model: ['1', 0], positive: ['10', 0], negative: ['11', 0], cfg: 6 }],
      {
        '3': ['VAELoader', { vae_name: 'pixel_space' }],
      },
    );
    delete graph.models['3'];
    const { bindings, files } = bound(graph);
    expect(Object.keys(bindings.files)).not.toContain('vae');
    expect(files.map((one) => one.name)).toEqual(['unet.safetensors', 'te.safetensors']);
  });
});

describe('size and files', () => {
  it('adds a ModelSampling node that carries a width and a height, and not one that carries only a shift', () => {
    const guider = [
      'CFGGuider',
      { model: ['20', 0], positive: ['10', 0], negative: ['11', 0], cfg: 6 },
    ] as const;
    const withFlux = advanced(guider, {
      '20': [
        'ModelSamplingFlux',
        { model: ['1', 0], max_shift: 1.15, base_shift: 0.5, width: 1024, height: 1024 },
      ],
      '21': ['ModelSamplingAuraFlow', { model: ['20', 0], shift: 3 }],
      '15': ['BasicScheduler', { model: ['21', 0], scheduler: 'simple', steps: 30, denoise: 1 }],
    });
    expect(bound(withFlux).bindings.size).toEqual([
      { node: '16', width: 'width', height: 'height', batch: 'batch_size' },
      { node: '20', width: 'width', height: 'height' },
    ]);
  });

  it('names one role per slot of a DualCLIPLoader and a QuadrupleCLIPLoader', () => {
    const dual = classic({
      '2': ['CLIPTextEncode', { text: 'pos', clip: ['30', 0] }],
      '3': ['CLIPTextEncode', { text: 'neg', clip: ['30', 0] }],
      '30': [
        'DualCLIPLoader',
        {
          clip_name1: 'a.safetensors',
          clip_name2: 'b.safetensors',
          type: 'flux',
          device: 'default',
        },
      ],
    });
    dual.models['30'] = [
      ref('a.safetensors', 'text_encoders'),
      ref('b.safetensors', 'text_encoders'),
    ];
    expect(Object.keys(bound(dual).bindings.files).sort()).toEqual([
      'checkpoint',
      'textEncoder',
      'textEncoder2',
    ]);
    const quad = classic({
      '2': ['CLIPTextEncode', { text: 'pos', clip: ['30', 0] }],
      '3': ['CLIPTextEncode', { text: 'neg', clip: ['30', 0] }],
      '30': [
        'QuadrupleCLIPLoader',
        { clip_name1: 'a', clip_name2: 'b', clip_name3: 'c', clip_name4: 'd' },
      ],
    });
    quad.models['30'] = ['a', 'b', 'c', 'd'].map((name) => ref(name, 'text_encoders'));
    expect(Object.keys(bound(quad).bindings.files).sort()).toEqual([
      'checkpoint',
      'textEncoder',
      'textEncoder2',
      'textEncoder3',
      'textEncoder4',
    ]);
  });

  it('refuses a loader file the node does not list and a wrong folder', () => {
    const lonely = classic();
    delete lonely.models['1'];
    expect(code(lonely)).toBe('file-without-url');
    const wrong = classic();
    wrong.models['1'] = [ref('base.safetensors', 'vae')];
    expect(code(wrong)).toBe('folder-mismatch');
  });
});
