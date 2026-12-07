import { describe, expect, it } from 'vitest';

import { applyRecipes, idsAbove, placeTextEncoder } from './graph-recipes.ts';
import { modeInputs } from './manifest.ts';

import type { ComfyGraph } from './adapter-object-info.ts';
import type { ManifestMode } from './manifest.ts';
import type { ResolvedImage } from './resolved-job.ts';
import type { RecipeJob } from './graph-recipes.ts';
import type { RecipeAnchors } from './template-bindings.ts';

const image = (index: number, width: number, height: number): ResolvedImage => ({
  ref: `ast_00000000${String(index)}0`,
  sha256: String(index).repeat(64),
  path: `E:\\in\\${String(index)}.png`,
  width,
  height,
});

const job: RecipeJob = {
  width: 1024,
  height: 1024,
  steps: 20,
  refs: [],
  init: image(1, 512, 512),
  mask: image(2, 512, 512),
};

/** The text-to-image graphs of three shapes: `KSampler`, `SamplerCustomAdvanced` over a scheduler's `denoise`, and one over sigmas alone. */
type ShapeName = 'ksampler' | 'custom' | 'sigmas';
const SHAPES: Record<ShapeName, { graph: ComfyGraph; anchors: RecipeAnchors }> = {
  ksampler: {
    graph: {
      '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'm.safetensors' } },
      '2': { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
      '3': {
        class_type: 'KSampler',
        inputs: { model: ['1', 0], latent_image: ['2', 0], steps: 20, denoise: 1 },
      },
      '4': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['1', 2] } },
      '5': { class_type: 'SaveImage', inputs: { images: ['4', 0], filename_prefix: 'x' } },
    },
    anchors: {
      latent: { node: '3', input: 'latent_image' },
      vae: { node: '1', output: 2 },
      picture: { node: '5', input: 'images' },
      strength: { by: 'denoise', node: '3', input: 'denoise' },
    },
  },
  custom: {
    graph: {
      '1': { class_type: 'UNETLoader', inputs: { unet_name: 'm.safetensors' } },
      '2': { class_type: 'VAELoader', inputs: { vae_name: 'ae.safetensors' } },
      '3': {
        class_type: 'EmptySD3LatentImage',
        inputs: { width: 1024, height: 1024, batch_size: 1 },
      },
      '4': { class_type: 'BasicScheduler', inputs: { model: ['1', 0], steps: 20, denoise: 1 } },
      '5': {
        class_type: 'SamplerCustomAdvanced',
        inputs: { latent_image: ['3', 0], sigmas: ['4', 0] },
      },
      '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['2', 0] } },
      '7': { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'x' } },
    },
    anchors: {
      latent: { node: '5', input: 'latent_image' },
      vae: { node: '2', output: 0 },
      picture: { node: '7', input: 'images' },
      strength: { by: 'denoise', node: '4', input: 'denoise' },
    },
  },
  sigmas: {
    graph: {
      '1': { class_type: 'UNETLoader', inputs: { unet_name: 'm.safetensors' } },
      '2': { class_type: 'VAELoader', inputs: { vae_name: 'ae.safetensors' } },
      '3': {
        class_type: 'EmptyFlux2LatentImage',
        inputs: { width: 1024, height: 1024, batch_size: 1 },
      },
      '4': { class_type: 'Flux2Scheduler', inputs: { steps: 20, width: 1024, height: 1024 } },
      '5': {
        class_type: 'SamplerCustomAdvanced',
        inputs: { latent_image: ['3', 0], sigmas: ['4', 0] },
      },
      '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['2', 0] } },
      '7': { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'x' } },
    },
    anchors: {
      latent: { node: '5', input: 'latent_image' },
      vae: { node: '2', output: 0 },
      picture: { node: '7', input: 'images' },
      strength: { by: 'sigmas', node: '5', input: 'sigmas' },
    },
  },
};

const IMG2IMG: ManifestMode = { strength: 0.65 };
const INPAINT: ManifestMode = { init: true, mask: true, size: 'init' };

const made = (shape: ShapeName, mode: ManifestMode): ComfyGraph => {
  const { graph, anchors } = SHAPES[shape];
  const out = structuredClone(graph);
  applyRecipes(out, anchors, job, { inputs: modeInputs(mode), ids: idsAbove(out) });
  return out;
};

/** A text-to-image graph with its encoder: where the sampler reads its conditioning from (`via`, input names from the sampler on). */
interface Encoded {
  readonly graph: ComfyGraph;
  readonly anchors: RecipeAnchors;
  readonly texts: { node: string; input: string }[];
  readonly via: string[];
  readonly sampler: string;
}

const plainEncoder = (): Encoded => ({
  graph: {
    ...structuredClone(SHAPES.ksampler.graph),
    '3': {
      class_type: 'KSampler',
      inputs: {
        model: ['1', 0],
        positive: ['6', 0],
        latent_image: ['2', 0],
        steps: 20,
        denoise: 1,
      },
    },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: 'frame', clip: ['1', 1] } },
  },
  anchors: SHAPES.ksampler.anchors,
  texts: [{ node: '6', input: 'text' }],
  via: ['positive'],
  sampler: 'KSampler',
});
const fluxEncoder = (): Encoded => ({
  graph: {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'm.safetensors' } },
    '2': { class_type: 'VAELoader', inputs: { vae_name: 'ae.safetensors' } },
    '3': { class_type: 'DualCLIPLoader', inputs: { clip_name1: 'a', clip_name2: 'b' } },
    '4': {
      class_type: 'CLIPTextEncodeFlux',
      inputs: { clip: ['3', 0], clip_l: 'frame', t5xxl: 'frame', guidance: 3.5 },
    },
    '5': { class_type: 'BasicGuider', inputs: { model: ['1', 0], conditioning: ['4', 0] } },
    '6': {
      class_type: 'EmptySD3LatentImage',
      inputs: { width: 1024, height: 1024, batch_size: 1 },
    },
    '7': { class_type: 'BasicScheduler', inputs: { model: ['1', 0], steps: 20, denoise: 1 } },
    '8': {
      class_type: 'SamplerCustomAdvanced',
      inputs: { guider: ['5', 0], latent_image: ['6', 0], sigmas: ['7', 0] },
    },
    '9': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['2', 0] } },
    '10': { class_type: 'SaveImage', inputs: { images: ['9', 0], filename_prefix: 'x' } },
  },
  anchors: {
    latent: { node: '8', input: 'latent_image' },
    vae: { node: '2', output: 0 },
    picture: { node: '10', input: 'images' },
    strength: { by: 'denoise', node: '7', input: 'denoise' },
  },
  texts: [
    { node: '4', input: 'clip_l' },
    { node: '4', input: 't5xxl' },
  ],
  via: ['guider', 'conditioning'],
  sampler: 'SamplerCustomAdvanced',
});
const editEncoder = (): Encoded => {
  const plain = plainEncoder();
  return {
    ...plain,
    graph: {
      ...plain.graph,
      '6': {
        class_type: 'TextEncodeQwenImageEditPlus',
        inputs: { prompt: 'frame', clip: ['1', 1] },
      },
    },
    anchors: { ...plain.anchors, refs: { node: '6', slots: ['image1'], vae: 'vae' } },
    texts: [{ node: '6', input: 'prompt' }],
  };
};

describe('applyRecipes on detail areas with their own text', () => {
  const area = { x: 0, y: 0, width: 200, height: 200 };
  const boxes = [
    { ...area, prompt: 'a red car' },
    { ...area, x: 250 },
  ];
  const draw = (encoded: Encoded): { graph: ComfyGraph; encoders: ComfyGraph[string][] } => {
    const graph = structuredClone(encoded.graph);
    const mode: ManifestMode =
      encoded.anchors.refs === undefined ? INPAINT : { ...INPAINT, refs: { min: 0, max: 1 } };
    applyRecipes(
      graph,
      encoded.anchors,
      { ...job, detail: { strength: 0.4, boxes } },
      { inputs: modeInputs(mode), ids: idsAbove(graph), texts: encoded.texts },
    );
    // the area edit's own sampler comes first; each area's copy follows in the areas' order
    const copies = Object.values(graph)
      .filter(
        (node) =>
          node.class_type === encoded.sampler &&
          Array.isArray(node.inputs.latent_image) &&
          graph[(node.inputs.latent_image as [string, number])[0]]?.class_type ===
            'SetLatentNoiseMask',
      )
      .slice(-boxes.length);
    const encoders = copies.map((copy) => {
      let node = copy;
      for (const input of encoded.via) {
        node = graph[(node.inputs[input] as [string, number])[0]] ?? node;
      }
      return node;
    });
    return { graph, encoders };
  };

  it.each([
    ['a plain text encoder', plainEncoder],
    ['a FLUX double encoder', fluxEncoder],
    ['an editing encoder', editEncoder],
  ])(
    'gives the area with a text its own copy of %s and leaves the other on the frame’s',
    (_name, build) => {
      const encoded = build();
      const { graph, encoders } = draw(encoded);
      const [own, shared] = encoders;
      const original = graph[encoded.texts[0]?.node ?? ''];

      expect(encoders).toHaveLength(2);
      expect(shared).toBe(original);
      expect(own).not.toBe(original);
      expect(own?.class_type).toBe(original?.class_type);
      for (const slot of encoded.texts) {
        expect(own?.inputs[slot.input]).toBe('a red car');
        expect(original?.inputs[slot.input]).toBe('frame');
      }
    },
  );

  it('gives the editing encoder’s copy no picture, neither the crop nor the base, the frame’s own encoder keeping its base', () => {
    const { encoders } = draw(editEncoder());
    const [own, shared] = encoders;

    expect(own?.inputs).not.toHaveProperty('image1');
    expect(shared?.inputs).toHaveProperty('image1');
  });
});

describe('applyRecipes on a start image and an area edit', () => {
  it.each(['ksampler', 'custom', 'sigmas'] as const)(
    'makes the golden graphs of the %s shape',
    (shape) => {
      expect(made(shape, IMG2IMG)).toMatchSnapshot('img2img');
      expect(made(shape, INPAINT)).toMatchSnapshot('inpaint');
    },
  );

  it('puts the strength where the shape takes it: a denoise, a split of the sigmas, a first step', () => {
    expect(made('ksampler', IMG2IMG)['3']?.inputs.denoise).toBe(0.65);
    expect(made('custom', IMG2IMG)['4']?.inputs.denoise).toBe(0.65);
    const split = Object.values(made('sigmas', IMG2IMG)).find(
      (node) => node.class_type === 'SplitSigmasDenoise',
    );
    expect(split?.inputs).toEqual({ sigmas: ['4', 0], denoise: 0.65 });
    const chain = SHAPES.ksampler;
    const advanced = structuredClone(chain.graph);
    advanced['3'] = {
      class_type: 'KSamplerAdvanced',
      inputs: { model: ['1', 0], latent_image: ['2', 0], start_at_step: 0 },
    };
    const anchors: RecipeAnchors = {
      ...chain.anchors,
      strength: { by: 'startAt', node: '3', input: 'start_at_step' },
    };
    applyRecipes(
      advanced,
      anchors,
      { ...job, strength: 0.25 },
      { inputs: modeInputs(IMG2IMG), ids: idsAbove(advanced) },
    );
    expect(advanced['3'].inputs.start_at_step).toBe(15);
  });

  it("pastes the decode back over the base's own alpha through the soft mask, and cuts what no longer reaches the output", () => {
    const graph = made('ksampler', INPAINT);
    const paste = Object.values(graph).find((node) => node.class_type === 'ImageCompositeMasked');
    expect(graph['5']?.inputs.images).toEqual(['1312', 0]);
    expect(paste?.inputs).toMatchObject({ source: ['4', 0], resize_source: false });
    expect(graph['2']).toBeUndefined();
  });

  it('feathers each detail area by its own size: 8% of its short side in px, from 2 to 24', () => {
    const feather = (side: number): { radius: unknown; sigma: unknown } => {
      const { graph, anchors } = SHAPES.ksampler;
      const out = structuredClone(graph);
      const bounds = { x: 50, y: 50, width: side, height: side + 100 };
      const detail = { strength: 0.4, boxes: [{ x: 0, y: 0, width: 512, height: 512, bounds }] };
      applyRecipes(
        out,
        anchors,
        { ...job, detail },
        { inputs: modeInputs(INPAINT), ids: idsAbove(out) },
      );
      const blurs = Object.values(out).filter((node) => node.class_type === 'ImageBlur');
      // the area edit's own blur comes first; the area's is the last one
      return { radius: blurs.at(-1)?.inputs.blur_radius, sigma: blurs.at(-1)?.inputs.sigma };
    };

    expect(feather(50)).toEqual({ radius: 4, sigma: 1.3 });
    expect(feather(400)).toEqual({ radius: 24, sigma: 8 });
    expect(feather(10)).toEqual({ radius: 2, sigma: 0.7 });
  });

  it('builds an area’s mask from its own stroke only, at its offset in the box, though a neighbour’s stroke lies in the box', () => {
    const { graph, anchors } = SHAPES.ksampler;
    const out = structuredClone(graph);
    const first = { x: 100, y: 100, width: 200, height: 200 };
    const boxes = [
      { ...first, bounds: { x: 150, y: 160, width: 50, height: 40 } },
      // its stroke lies inside the first box
      {
        x: 180,
        y: 100,
        width: 200,
        height: 200,
        bounds: { x: 260, y: 150, width: 50, height: 50 },
      },
    ];
    applyRecipes(
      out,
      anchors,
      { ...job, detail: { strength: 0.4, boxes } },
      { inputs: modeInputs(INPAINT), ids: idsAbove(out) },
    );

    const composites = Object.values(out).filter((node) => node.class_type === 'MaskComposite');
    const [own] = composites;
    expect(composites).toHaveLength(boxes.length);
    expect(own?.inputs).toMatchObject({ x: 50, y: 60, operation: 'add' });
    const empty = out[(own?.inputs.destination as [string, number])[0]];
    expect(empty).toMatchObject({
      class_type: 'SolidMask',
      inputs: { value: 0, width: 200, height: 200 },
    });
    const read = out[(own?.inputs.source as [string, number])[0]];
    const crop = out[(read?.inputs.image as [string, number])[0]];
    expect(crop).toMatchObject({
      class_type: 'ImageCrop',
      inputs: { x: 150, y: 160, width: 50, height: 40 },
    });
  });

  it('keeps the entry on a text-to-image job and sends the text encoder to the processor on request', () => {
    const shape = SHAPES.ksampler;
    const graph = structuredClone(shape.graph);
    applyRecipes(graph, shape.anchors, job, { inputs: modeInputs({}), ids: idsAbove(graph) });
    expect(graph).toEqual(shape.graph);
    const loader: ComfyGraph = {
      '1': { class_type: 'CLIPLoader', inputs: { device: 'default' } },
    };
    placeTextEncoder(loader, { ...shape.anchors, device: { node: '1', input: 'device' } }, 'cpu');
    expect(loader['1']?.inputs.device).toBe('cpu');
  });
});

describe('applyRecipes on remove areas', () => {
  const removed = (encoded: Encoded, fix: boolean): ComfyGraph => {
    const graph = structuredClone(encoded.graph);
    const mode: ManifestMode =
      encoded.anchors.refs === undefined ? INPAINT : { ...INPAINT, refs: { min: 0, max: 1 } };
    applyRecipes(
      graph,
      encoded.anchors,
      { ...job, remove: { prompt: 'cleared', fix } },
      { inputs: modeInputs(mode), ids: idsAbove(graph), texts: encoded.texts },
    );
    return graph;
  };
  const encodersOf = (graph: ComfyGraph, encoded: Encoded) => {
    let copy = Object.values(graph).find(
      (node) => (node.inputs.latent_image as [string, number] | undefined)?.[0] === '8010',
    );
    for (const input of encoded.via) {
      copy = graph[(copy?.inputs[input] as [string, number])[0]];
    }
    const [text, own] = [encoded.texts[0]?.input ?? '', graph[encoded.texts[0]?.node ?? '']];
    return {
      copy: { text: copy?.inputs[text], picture: copy?.inputs.image1 },
      own: { text: own?.inputs[text], picture: own?.inputs.image1 },
    };
  };

  it.each([
    ['a plain text encoder', plainEncoder],
    ['an editing encoder', editEncoder],
  ])(
    'repaints the blue channel from a copy of the sampler with its own text before the red channel, with %s',
    (_name, build) => {
      const encoded = build();
      const graph = removed(encoded, true);
      const { copy, own } = encodersOf(graph, encoded);

      expect([copy.text, own.text]).toEqual(['cleared', 'frame']);
      // the remove copy holds no picture, whatever the edit's encoder shows the base in
      expect([copy.picture, own.picture]).toEqual(
        encoded.anchors.refs === undefined ? [undefined, undefined] : [undefined, ['1318', 0]],
      );
      expect([graph['8005']?.inputs.channel, graph['1305']?.inputs.channel]).toEqual([
        'blue',
        'red',
      ]);
      expect(graph['1318']?.inputs.image).toEqual(['8012', 0]);
      expect(graph['5']?.inputs.images).toEqual(['1312', 0]);
    },
  );

  it('is the whole job when no edit area follows: the output reads the remove pass and the frame’s own sampler is cut', () => {
    const graph = removed(plainEncoder(), false);

    expect(graph['5']?.inputs.images).toEqual(['8012', 0]);
    expect([graph['3'], graph['6'], graph['1305']]).toEqual([undefined, undefined, undefined]);
  });
});
