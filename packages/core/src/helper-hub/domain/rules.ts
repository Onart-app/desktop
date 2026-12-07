import { isRecord } from '@onart/contracts';

import type { HelperReason } from '@onart/contracts';

// What the engine can run, as rules over what a source says: a name match against the engine's registry would be
// wrong (`realplksr` matches no id and runs), so the refusals are a deny list of what the spike saw fail, and a header rule for the
// cut-outs. Anything else is unmarked: a failure is worded at the job.

/** An architecture and why the engine does not run it: `UnsupportedModelError` with an empty message, or (`ditn`) noise with no error. */
const DENIED_ARCHITECTURES: ReadonlySet<string> = new Set([
  'srformer',
  'sofvsr',
  'cain',
  'cain-yuv',
  'edsr',
  'ludvae',
  'ditn',
]);

/** The reason an upscaler of this architecture is not run, or `undefined` for an architecture the engine reads or does not name. */
export const upscalerReason = (
  architecture: string | undefined,
): { reason: HelperReason; detail: string } | undefined =>
  architecture !== undefined && DENIED_ARCHITECTURES.has(architecture.toLowerCase())
    ? { reason: 'engine-unreadable', detail: architecture }
    : undefined;

/** A key only the stock BiRefNet architecture has: the loader's own test (`bg_removal_model.py`). */
const BIREFNET_KEY = 'bb.layers.1.blocks.0.attn.relative_position_index';
/** The stock architecture's patch embedding width; the `_lite` files have 96 and fail to load although they pass the key test. */
const BIREFNET_PATCH_KEY = 'bb.patch_embed.proj.weight';
const BIREFNET_PATCH_WIDTH = 192;

/** Why a safetensors header is not the stock BiRefNet the engine's loader reads, or `undefined` when it is one. */
export function birefnetRefusal(header: unknown): string | undefined {
  if (!isRecord(header) || !(BIREFNET_KEY in header)) {
    return 'not-birefnet';
  }
  const embed = header[BIREFNET_PATCH_KEY];
  const shape = isRecord(embed) ? embed.shape : undefined;
  return Array.isArray(shape) && shape[0] === BIREFNET_PATCH_WIDTH ? undefined : 'patch-embed';
}
