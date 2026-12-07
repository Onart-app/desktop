/**
 * The helper catalog's repos of the fake Hugging Face (the cut-out models the catalog lists by the `BiRefNet` search): the stock model's
 * header, and a gated repo of the same shape whose file is locked until a token is stored. Weights are real safetensors headers with a few
 * bytes of data, so the catalog's header rule gives its real verdict.
 */
import { safetensorsBytes } from '../safetensors.ts';

import type { FakeRepo } from '../fake-hf.ts';

/** The stock BiRefNet's header: the key only it has, and the patch embedding of its width. */
export const BIREFNET_STOCK_HEADER = {
  'bb.layers.1.blocks.0.attn.relative_position_index': {
    dtype: 'I64',
    shape: [1],
    data_offsets: [0, 0],
  },
  'bb.patch_embed.proj.weight': { dtype: 'F32', shape: [192, 3, 4, 4], data_offsets: [0, 0] },
};

/** The repo ComfyUI's own template names: the catalog's cut-out source reads it first, and a source that cannot read one of its repos fails whole, so a world that lists the gated one holds this too. */
export const BIREFNET_FLAT_REPO = 'Comfy-Org/BiRefNet';

/** The gated cut-out repo: listed by the catalog with its download locked until the token is stored. */
export const GATED_CUTOUT_REPO = 'acme/BiRefNet-licensed';
/** The one weight file of {@link GATED_CUTOUT_REPO}. */
export const GATED_CUTOUT_FILE = 'birefnet-licensed.safetensors';
/** The helper id of {@link GATED_CUTOUT_FILE}'s row. */
export const GATED_CUTOUT_ID = `cutout:hf/${GATED_CUTOUT_REPO}/${GATED_CUTOUT_FILE}`;

/** The stock BiRefNet repo of ComfyUI's template: one weight file, the header the catalog's rule accepts. */
export const stockCutoutRepo = (): FakeRepo => ({
  id: BIREFNET_FLAT_REPO,
  license: 'mit',
  files: { 'birefnet.safetensors': safetensorsBytes(BIREFNET_STOCK_HEADER) },
});

/** A gated BiRefNet repo (a licence to accept on the site): its files take the fake's token as a bearer. */
export const gatedCutoutRepo = (): FakeRepo => ({
  id: GATED_CUTOUT_REPO,
  gated: 'auto',
  license: 'other',
  likes: 7,
  downloads: 120,
  files: { [GATED_CUTOUT_FILE]: safetensorsBytes(BIREFNET_STOCK_HEADER, 'licensed-weights') },
});
