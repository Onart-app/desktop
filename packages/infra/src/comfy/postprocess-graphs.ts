import { AppError, sessionGraph } from '@onart/contracts';

import { postProcessModelFile } from './postprocess-models.ts';

import type { EngineJob, EnginePostJob, EnginePostProcessKind } from '@onart/contracts';

/** A link to another node's output: `[nodeId, outputIndex]`. */
type Link = readonly [string, number];

/** One node of an API-format graph: its class and its inputs (values or links). */
interface GraphNode {
  readonly class_type: string;
  readonly inputs: Record<string, string | number | Link>;
}

/** An API-format ComfyUI graph: node id → node. */
type Graph = Record<string, GraphNode>;

/**
 * The upscale model today's presses run, by file name, read from the download list so the graph asks for the file
 * the list pins. ComfyUI resolves it through its `upscale_models` folder paths
 * (`engines/comfy/extra_model_paths.yaml`: the user's model roots, read-only); a missing
 * file is the engine's own "Value not in list" refusal, shown as one human line.
 */
const UPSCALE_MODEL = postProcessModelFile('upscale-2048');

/** The degrid node's defaults, written out because ComfyUI's API format takes no defaults. */
const DEGRID = { period: 8, radius: 2.5 } as const;

/** The engine's own name of a file under a model folder: its combos list a subfolder's file with the system's separator. */
const engineName = (file: string): string => file.replaceAll('/', '\\');

/**
 * The graph of a pipeline, one node after another: `add` gives a node the next id and returns its link, so the ids of
 * an optional step never have to be counted by hand and every link points at an earlier node.
 */
const chain = (): {
  graph: Graph;
  add: (class_type: string, inputs: GraphNode['inputs']) => string;
} => {
  const graph: Record<string, GraphNode> = {};
  return {
    graph,
    add: (class_type, inputs) => {
      const id = String(Object.keys(graph).length + 1);
      graph[id] = { class_type, inputs };
      return id;
    },
  };
};

/** `LoadImage` of the staged source, and, for a transparent one, `JoinImageWithAlpha` after it (see {@link upscale}); the link of the picture. */
const addSource = (add: ReturnType<typeof chain>['add'], job: EnginePostJob): string => {
  const image = add('LoadImage', { image: job.input.name });
  return job.transparent === true
    ? add('JoinImageWithAlpha', { image: [image, 0], alpha: [image, 1] })
    : image;
};

/**
 * The upscale (ComfyUI's standard upscale-with-model after the degrid, the 2048 polish path), one builder for `upscale-2048` and `upscale`
 * over the picked model: the source → optional `JoinImageWithAlpha` → optional `OnartDegrid` (FFT notch of the latent grid) → `UpscaleModelLoader` → `ImageUpscaleWithModel` (the model's own scale, whatever it is) → `ImageScale` Lanczos to the
 * target size → `SaveImage`. `LoadImage` reads the staged content-hash name; the prefix puts the file in `output\onart\`.
 * Without a `helper` it is Remacri, and with the degrid it is the graph the user's frames were always made by.

 * A transparent source gets `JoinImageWithAlpha` right after `LoadImage`: `LoadImage`'s IMAGE is RGB only and its alpha
 * leaves as output 1 (a mask, 1 − alpha, which the join inverts back), so without the join the saved PNG is opaque. The
 * degrid passes a fourth channel through, the upscale model and the resize carry it, and `SaveImage` keeps it.
 */
const upscaleSpandrel = (job: EnginePostJob): Graph => {
  const { graph, add } = chain();
  let image = addSource(add, job);
  if (job.degrid !== false) {
    image = add('OnartDegrid', { image: [image, 0], ...DEGRID });
  }
  const model = add('UpscaleModelLoader', {
    model_name: job.helper === undefined ? UPSCALE_MODEL : engineName(job.helper.file),
  });
  image = add('ImageUpscaleWithModel', { upscale_model: [model, 0], image: [image, 0] });
  image = add('ImageScale', {
    image: [image, 0],
    upscale_method: 'lanczos',
    width: job.target.width,
    height: job.target.height,
    crop: 'disabled',
  });
  add('SaveImage', { images: [image, 0], filename_prefix: `onart/${job.jobId}` });
  return graph;
};

/** The tiles of SeedVR2's encode and decode, as the engine's own template sets them. */
const SEEDVR2_TILES = {
  tile_size: 512,
  overlap: 128,
  temporal_size: 64,
  temporal_overlap: 8,
} as const;

/** The role of SeedVR2's VAE among the files of its helper. */
const SEEDVR2_VAE_ROLE = 'vae';

/**
 * The upscale on SeedVR2 (the engine's own nodes over a diffusion model and its VAE): the source → optional `JoinImageWithAlpha` (the
 * nodes below take pictures of three channels and give the alpha back from the resized original) → `ImageScale` Lanczos to the target →
 * `SeedVR2Preprocess` → `VAEEncodeTiled` over the VAE → `UNETLoader` → `SeedVR2Conditioning` → one `KSampler` step at full denoise from
 * the encoded picture (a fixed seed, so one press makes one picture) → `VAEDecodeTiled` → `SeedVR2PostProcessing` (colours matched in
 * Lab) → `SaveImage`.
 */
const upscaleSeedvr2 = (
  job: EnginePostJob,
  helper: NonNullable<EnginePostJob['helper']>,
): Graph => {
  const vae = helper.companions?.[SEEDVR2_VAE_ROLE]?.file;
  if (vae === undefined) {
    throw new AppError('INTERNAL', 'A SeedVR2 upscale job names no VAE file');
  }
  const { graph, add } = chain();
  const resized = add('ImageScale', {
    image: [addSource(add, job), 0],
    upscale_method: 'lanczos',
    width: job.target.width,
    height: job.target.height,
    crop: 'disabled',
  });
  const prepared = add('SeedVR2Preprocess', { resized_images: [resized, 0] });
  const vaeLoader = add('VAELoader', { vae_name: engineName(vae) });
  const latent = add('VAEEncodeTiled', {
    pixels: [prepared, 0],
    vae: [vaeLoader, 0],
    ...SEEDVR2_TILES,
  });
  const model = add('UNETLoader', { unet_name: engineName(helper.file), weight_dtype: 'default' });
  const conditioning = add('SeedVR2Conditioning', {
    model: [model, 0],
    vae_conditioning: [latent, 0],
  });
  const sampled = add('KSampler', {
    model: [model, 0],
    seed: 0,
    steps: 1,
    cfg: 1,
    sampler_name: 'euler',
    scheduler: 'simple',
    positive: [conditioning, 0],
    negative: [conditioning, 1],
    latent_image: [latent, 0],
    denoise: 1,
  });
  const decoded = add('VAEDecodeTiled', {
    samples: [sampled, 0],
    vae: [vaeLoader, 0],
    ...SEEDVR2_TILES,
  });
  const result = add('SeedVR2PostProcessing', {
    images: [decoded, 0],
    original_resized_images: [resized, 0],
    color_correction_method: 'lab',
  });
  add('SaveImage', { images: [result, 0], filename_prefix: `onart/${job.jobId}` });
  return graph;
};

/** The upscale by what runs the helper: SeedVR2's nodes, else the spandrel loader (Remacri without a helper). */
const upscale = (job: EnginePostJob): Graph =>
  job.helper?.runner === 'seedvr2' ? upscaleSeedvr2(job, job.helper) : upscaleSpandrel(job);

/** InSPyReNet's `mode` of a checkpoint by its file name (`ckpt_base_nightly.pth` → `base-nightly`); `base` without a pick. */
const inspyrenetMode = (file: string | undefined): string =>
  /ckpt_([\w-]+)\.pth$/i
    .exec(file ?? '')?.[1]
    ?.toLowerCase()
    .replaceAll('_', '-') ?? 'base';

/**
 * `cutout`: the source → `OnartCutout` (InSPyReNet through transparent-background,
 * weights never downloaded) → its `rgba` output (index 0) → `SaveImage`, which keeps the alpha
 * channel of the PNG. The node's `mode` is the checkpoint's flavour (`base`), read from the file's name, not the output type.
 */
const cutoutInspyrenet = (job: EnginePostJob): Graph => ({
  '1': { class_type: 'LoadImage', inputs: { image: job.input.name } },
  '2': {
    class_type: 'OnartCutout',
    inputs: { image: ['1', 0], mode: inspyrenetMode(job.helper?.file) },
  },
  '3': {
    class_type: 'SaveImage',
    inputs: { images: ['2', 0], filename_prefix: `onart/${job.jobId}` },
  },
});

/**
 * `cutout` on a stock BiRefNet file: the engine's own `LoadBackgroundRemovalModel` and `RemoveBackground` (a mask the size of the
 * source) → `InvertMask` (the join takes alpha = 1 − mask) → `JoinImageWithAlpha` → `SaveImage`. Nothing of ours loads it.
 */
const cutoutBirefnet = (job: EnginePostJob, file: string): Graph => {
  const { graph, add } = chain();
  const image = add('LoadImage', { image: job.input.name });
  const model = add('LoadBackgroundRemovalModel', { bg_removal_name: engineName(file) });
  const mask = add('RemoveBackground', { bg_removal_model: [model, 0], image: [image, 0] });
  const inverted = add('InvertMask', { mask: [mask, 0] });
  const joined = add('JoinImageWithAlpha', { image: [image, 0], alpha: [inverted, 0] });
  add('SaveImage', { images: [joined, 0], filename_prefix: `onart/${job.jobId}` });
  return graph;
};

/**
 * `cutout` on a nobg model file: the source → `OnartNobgCutout` (our port of the nobg BiRefNet, over the file alone) → its `rgba`
 * output (index 0, the source's pixels with the predicted alpha at the source's size) → `SaveImage`.
 */
const cutoutNobg = (job: EnginePostJob, file: string): Graph => ({
  '1': { class_type: 'LoadImage', inputs: { image: job.input.name } },
  '2': {
    class_type: 'OnartNobgCutout',
    inputs: { image: ['1', 0], model_name: engineName(file) },
  },
  '3': {
    class_type: 'SaveImage',
    inputs: { images: ['2', 0], filename_prefix: `onart/${job.jobId}` },
  },
});

/**
 * `cutout` by what runs the picked file: a stock BiRefNet through the stock nodes, a nobg model through our node of it, anything else
 * (InSPyReNet, the default) through ours.
 */
const cutout = (job: EnginePostJob): Graph => {
  const helper = job.helper;
  if (helper?.runner === 'birefnet') {
    return cutoutBirefnet(job, helper.file);
  }
  return helper?.runner === 'nobg' ? cutoutNobg(job, helper.file) : cutoutInspyrenet(job);
};

/**
 * `restore`: the source → optional `JoinImageWithAlpha` → `UpscaleModelLoader` over the picked restorer → `ImageUpscaleWithModel` →
 * `SaveImage`. A ×1 model keeps the picture's size, so there is no degrid and no resize. The restorer is always named: there is no
 * default file to fall back on.
 */
const restore = (job: EnginePostJob): Graph => {
  if (job.helper === undefined) {
    throw new AppError('INTERNAL', 'A restore job names no restorer model');
  }
  const { graph, add } = chain();
  let image = addSource(add, job);
  const model = add('UpscaleModelLoader', { model_name: engineName(job.helper.file) });
  image = add('ImageUpscaleWithModel', { upscale_model: [model, 0], image: [image, 0] });
  add('SaveImage', { images: [image, 0], filename_prefix: `onart/${job.jobId}` });
  return graph;
};

const GRAPHS: Record<EnginePostProcessKind, (job: EnginePostJob) => Graph> = {
  'upscale-2048': upscale,
  upscale,
  cutout,
  restore,
};

/**
 * The ComfyUI job of a post-processing procedure: the graph
 * of `job.kind` as the payload and the source image as the one staged input. Pure: no I/O, so
 * the golden test pins every node. For a session's job (`session`) the graph is its session variant
 * (`sessionGraph`): the result is kept in the engine's memory and the source is read from its stash, so the
 * engine's disk sees neither; `inputs` stays the source, whose bytes the engine stashes under `input.name`, and the job is
 * marked `session` so the engine takes the picture from its memory.
 */
export const buildPostProcessJob = (job: EnginePostJob, session = false): EngineJob => {
  const graph = GRAPHS[job.kind](job);
  return {
    jobId: job.jobId,
    engine: 'comfy',
    payload: session ? sessionGraph(graph) : graph,
    inputs: [job.input],
    ...(session ? { session: true } : {}),
  };
};
