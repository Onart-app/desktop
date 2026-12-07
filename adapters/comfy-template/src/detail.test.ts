import { checkGraph, DETAIL_STRENGTH } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { buildTemplateGraph } from './build-job.ts';
import { manifestChoices } from './fixtures/entry-checks.ts';
import { defaultJob } from './fixtures/jobs.ts';
import nodeListJson from '../node-lists/object-info-v0.44.2.json' with { type: 'json' };
import { TEMPLATE_ENTRIES } from './index.ts';

import type { ComfyGraph, ObjectInfoFixture, ResolvedImage, ResolvedJob } from '@onart/contracts';

/** The engine's whole node list: the graphs are checked against it as the engine would. */
const nodeList = nodeListJson as unknown as ObjectInfoFixture;

const picture = (name: string, hex: string): ResolvedImage => ({
  ref: `ast_00000000${name}`,
  sha256: hex.repeat(64),
  path: `E:\\check\\${name}.png`,
  width: 3000,
  height: 2000,
});

const BOXES = [
  { x: 100, y: 120, width: 300, height: 400, bounds: { x: 150, y: 190, width: 200, height: 260 } },
  {
    x: 2500,
    y: 1500,
    width: 500,
    height: 500,
    bounds: { x: 2650, y: 1650, width: 40, height: 60 },
  },
];

/** A detail request's job on the entry: `mode` takes the start image (and the mask when it is the area edit's). */
const detailJob = (id: string, mode: string): { job: ResolvedJob; graph: ComfyGraph } => {
  const entry = TEMPLATE_ENTRIES.find((one) => one.manifest.id === id);
  if (entry === undefined) {
    throw new Error(`no entry ${id}`);
  }
  const job: ResolvedJob = {
    ...defaultJob(entry.manifest),
    mode,
    width: 3000,
    height: 2000,
    init: picture('1', 'a'),
    mask: picture('2', 'b'),
    detail: { strength: DETAIL_STRENGTH.default, boxes: BOXES },
  };
  const graph = buildTemplateGraph(entry, job);
  const issues = checkGraph(graph, nodeList.specs, {
    runtimeChoices: new Set(['LoadImage.image']),
    manifestChoices: manifestChoices(entry),
  });
  expect(issues).toEqual([]);
  return { job, graph };
};

const countOf = (graph: ComfyGraph, type: string): number =>
  Object.values(graph).filter((node) => node.class_type === type).length;

/** The `ImageToMask` channels of the mask file's reads, in node-id order. */
const channelsRead = (graph: ComfyGraph): unknown[] =>
  Object.entries(graph)
    .filter(([, node]) => node.class_type === 'ImageToMask' && node.inputs.channel !== 'red')
    .map(([, node]) => node.inputs.channel);

/** The Qwen-Image 2.1 entries: an edit model whose encoder takes pictures, and its Turbo on a custom sampler. */
const QWEN = ['qwen-image-2.1', 'image-qwen-image-2-1-turbo-t2i'];
const SAMPLERS = new Set(['KSampler', 'SamplerCustomAdvanced']);

/** The boxes of the Qwen tests: each area carries the text its encoder copy is written. */
const TEXT_BOXES = BOXES.map((box) => ({ ...box, prompt: 'a sharp car' }));

/** The graph the entry builds for a job over its default one, checked as the engine would. */
const built = (id: string, over: Partial<ResolvedJob> & { mode: string }): ComfyGraph => {
  const entry = TEMPLATE_ENTRIES.find((one) => one.manifest.id === id);
  if (entry === undefined) {
    throw new Error(`no entry ${id}`);
  }
  const job: ResolvedJob = {
    ...defaultJob(entry.manifest),
    prompt: 'a red hat',
    promptResolved: 'a red hat',
    width: 3000,
    height: 2000,
    init: picture('1', 'a'),
    mask: picture('2', 'b'),
    ...over,
  };
  const graph = buildTemplateGraph(entry, job);
  expect(
    checkGraph(graph, nodeList.specs, {
      runtimeChoices: new Set(['LoadImage.image']),
      manifestChoices: manifestChoices(entry),
    }),
  ).toEqual([]);
  return graph;
};

/** For each encoder copy of Qwen that carries `text`, the inputs of it that hold a picture. */
const picturesOf = (graph: ComfyGraph, text: string): string[][] =>
  Object.values(graph)
    .filter((node) => node.class_type === 'TextEncodeQwenImage21' && node.inputs.prompt === text)
    .map((node) => Object.keys(node.inputs).filter((name) => name.startsWith('images.')));

/** The blur radii of the graph's `ImageBlur` nodes, each once, smallest first. */
const radiiOf = (graph: ComfyGraph): unknown[] =>
  [
    ...new Set(
      Object.values(graph)
        .filter((node) => node.class_type === 'ImageBlur')
        .map((node) => node.inputs.blur_radius),
    ),
  ].sort();

/** The id of the node a link reads. */
const sourceOf = (link: unknown): string => (link as [string, number])[0];

describe.each(QWEN)('the area passes on %s', (id) => {
  const remove = { prompt: 'a clean lawn', fix: true };

  it('keeps the area edit’s encoder on the base and gives the remove copy no picture', () => {
    const graph = built(id, { mode: 'inpaint', remove });

    expect(picturesOf(graph, 'a clean lawn')).toEqual([[]]);
    expect(picturesOf(graph, 'a red hat')).toEqual([['images.image_1']]);
  });

  it.each(['inpaint', 'img2img'])('gives a detail area no picture in %s', (mode) => {
    const detail = { strength: DETAIL_STRENGTH.default, boxes: TEXT_BOXES };

    expect(picturesOf(built(id, { mode, detail }), 'a sharp car')).toEqual(
      TEXT_BOXES.map(() => []),
    );
  });

  it('runs no edit pass over a mask with no edit area, with no detail beside it', () => {
    const graph = built(id, { mode: 'inpaint', remove: { prompt: 'a clean lawn', fix: false } });

    expect(picturesOf(graph, 'a clean lawn')).toEqual([[]]);
    expect(picturesOf(graph, 'a red hat')).toEqual([]);
  });

  it('feathers the edit and remove masks by their own radius, 24 where the job names none', () => {
    expect(radiiOf(built(id, { mode: 'inpaint', remove }))).toEqual([24]);
    expect(
      radiiOf(built(id, { mode: 'inpaint', remove, feather: { edit: 3, remove: 2 } })),
    ).toEqual([2, 3]);
  });

  it.each([
    ['inpaint', true],
    ['img2img', undefined],
  ] as const)(
    'draws detail areas alone in %s on the init: no edit pass, no sampler of the template',
    (mode, alone) => {
      const detail = {
        strength: DETAIL_STRENGTH.default,
        boxes: TEXT_BOXES,
        ...(alone === undefined ? {} : { alone }),
      };
      const graph = built(id, { mode, detail });

      expect(countOf(graph, 'EmptyLatentImage')).toBe(0);
      expect(Object.values(graph).filter((node) => SAMPLERS.has(node.class_type))).toHaveLength(
        BOXES.length,
      );
      expect(channelsRead(graph)).toEqual(BOXES.map(() => 'green'));
      const firstCrop = Object.values(graph).find(
        (node) => node.class_type === 'ImageCrop' && node.inputs.width === BOXES[0]?.width,
      );
      const joined = graph[sourceOf(firstCrop?.inputs.image)];
      expect(joined?.class_type).toBe('JoinImageWithAlpha');
      expect(graph[sourceOf(joined?.inputs.image)]?.class_type).toBe('LoadImage');
    },
  );
});

describe.each(['flux1-dev', 'sdxl-base'])('remove areas on %s', (id) => {
  it('repaints the blue channel from its own text before the red one, in a graph the engine accepts', () => {
    const entry = TEMPLATE_ENTRIES.find((one) => one.manifest.id === id);
    if (entry === undefined) {
      throw new Error(`no entry ${id}`);
    }
    const job: ResolvedJob = {
      ...defaultJob(entry.manifest),
      mode: 'inpaint',
      prompt: 'a red hat',
      promptResolved: 'a red hat',
      width: 3000,
      height: 2000,
      init: picture('1', 'a'),
      mask: picture('2', 'b'),
      remove: { prompt: 'remove the lamp', fix: true },
    };
    const graph = buildTemplateGraph(entry, job);

    expect(
      checkGraph(graph, nodeList.specs, {
        runtimeChoices: new Set(['LoadImage.image']),
        manifestChoices: manifestChoices(entry),
      }),
    ).toEqual([]);
    expect(countOf(graph, 'KSampler')).toBe(2);
    expect(
      Object.values(graph)
        .filter((node) => node.class_type === 'CLIPTextEncode')
        .map((node) => node.inputs.text),
    ).toEqual(expect.arrayContaining(['a red hat', 'remove the lamp']));
    expect(graph).toMatchSnapshot();
  });
});

describe.each(['flux1-dev', 'sdxl-base'])('detail areas on %s', (id) => {
  it('draws each area in a chain of its own: crop, enlarge, sample, scale back, match colour, composite', () => {
    const { graph } = detailJob(id, 'img2img');

    expect(countOf(graph, 'ImageCrop')).toBe(BOXES.length * 2);
    expect(countOf(graph, 'SetLatentNoiseMask')).toBe(BOXES.length);
    expect(countOf(graph, 'KSampler')).toBe(BOXES.length);
    expect(countOf(graph, 'ColorTransfer')).toBe(BOXES.length);
    expect(countOf(graph, 'ImageCompositeMasked')).toBe(BOXES.length);
    expect(countOf(graph, 'VAEDecode')).toBe(BOXES.length);
    expect(channelsRead(graph)).toEqual(BOXES.map(() => 'green'));
    expect(graph).toMatchSnapshot();
  });

  it('runs the area edit first and details its result, in one graph', () => {
    const { graph } = detailJob(id, 'inpaint');

    expect(countOf(graph, 'KSampler')).toBe(1 + BOXES.length);
    const crops = Object.values(graph).filter((node) => node.class_type === 'ImageCrop');
    const [firstCrop] = crops.filter((node) => node.inputs.width === BOXES[0]?.width);
    const edited = Object.entries(graph).find(
      ([, node]) => node.class_type === 'ImageCompositeMasked' && node.inputs.x === 0,
    );
    expect(firstCrop?.inputs.image).toEqual([edited?.[0], 0]);
    expect(channelsRead(graph)).toEqual(BOXES.map(() => 'green'));
  });
});
