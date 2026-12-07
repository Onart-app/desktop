import { ModelSourceSchema, PREVIEW_DECODER, sourceFileName } from '@onart/contracts';

import type { ModelSource } from '@onart/contracts';

/** One model file the studio manages beside the models, and where to download it. */
export interface PostProcessModel {
  /** The procedure that needs it (`upscale-2048`, `cutout`), or {@link PREVIEW_DECODER}. */
  readonly kind: 'upscale-2048' | 'cutout' | typeof PREVIEW_DECODER;
  /** The file name on disk (the URL's last segment). */
  readonly file: string;
  /** Pinned URL, size, sha256 and the folder relative to the root its consumer reads. */
  readonly source: ModelSource;
}

const model = (kind: PostProcessModel['kind'], raw: unknown): PostProcessModel => {
  const source = ModelSourceSchema.parse(raw);
  return { kind, file: sourceFileName(source), source };
};

/**
 * The studio-level list of model files beside the models: the post-processing procedures' and
 * the preview decoder's, the sources the manifests cannot carry because no adapter owns them. Validated when the
 * module loads, so an unpinned URL fails the start. `upscale-2048`'s Remacri is resolved by ComfyUI from
 * `upscale_models` (see `postprocess-graphs.ts`); `cutout`'s `ckpt_base.pth` is found by the
 * engine's `memory.py` in the `background_removal` folders of the model roots and passed to
 * transparent-background as an explicit path (its upstream md5 is `d692e3dd…`; the sha256 is our own).
 */
export const POSTPROCESS_MODELS: readonly PostProcessModel[] = [
  model('upscale-2048', {
    url: 'https://huggingface.co/FacehugmanIII/4x_foolhardy_Remacri/resolve/cc321d560d74ac924feac463373b8fc4f59fee31/4x_foolhardy_Remacri.pth',
    bytes: 67025055,
    sha256: 'e1a73bd89c2da1ae494774746398689048b5a892bd9653e146713f9df8bca86a',
    folder: 'upscale_models',
  }),
  model('cutout', {
    url: 'https://github.com/plemeri/transparent-background/releases/download/1.2.12/ckpt_base.pth',
    bytes: 367520613,
    sha256: '0a6fe2a73ab0532d6d0b8d82849a9760a226df719e3063d09b4149ece6f80fcd',
    folder: 'background_removal',
  }),
  // ComfyUI's previewer finds it by the latent format's name (`taeqi2_1_decoder`) among the files of `vae_approx`
  model(PREVIEW_DECODER, {
    url: 'https://github.com/madebyollin/taesd/raw/fdbae2df989db95761f482efb8977e1182fb68d2/taeqi2_1_decoder.pth',
    bytes: 15314938,
    sha256: '53c2212f4ea6c8ad06a30d4969d891f80339ff87bb3f77fe793848613d3a9042',
    folder: 'vae_approx',
  }),
];

/**
 * The file name of the model a procedure loads, read from its row so the graph and the download
 * list share one owner. Throws at module load when the row is missing, never at a job.
 */
export const postProcessModelFile = (kind: PostProcessModel['kind']): string => {
  const row = POSTPROCESS_MODELS.find((m) => m.kind === kind);
  if (row === undefined) {
    throw new Error(`no post-processing model row for ${kind}`);
  }
  return row.file;
};
