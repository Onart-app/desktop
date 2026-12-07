/**
 * Whether a VAE writes an alpha channel, read from the shapes in its safetensors header. The engine decides the same way: a VAE
 * outputs four channels when `decoder.head.2.weight` has four output channels (the Qwen-Image 2.1 and Wan layout) or the encoder's
 * `encoder.conv1.weight` takes four (the same layout, read from the other end). A checkpoint carries its VAE under
 * `first_stage_model.`. No hand list of models: the file says it.
 */
import { isRecord } from '@onart/contracts';

/** The channels of a VAE that draws a picture with its transparency. */
const RGBA_CHANNELS = 4;

/** The tensor a VAE's channel count is read from, and the axis of its shape that holds the count. */
const CHANNEL_TENSORS: readonly { readonly key: string; readonly axis: number }[] = [
  { key: 'decoder.head.2.weight', axis: 0 },
  { key: 'encoder.conv1.weight', axis: 1 },
];

/** The keys a VAE's tensors carry inside a whole checkpoint. */
const VAE_PREFIX = 'first_stage_model.';

/** The size of one axis of a tensor, or `undefined` when the header has no such tensor. */
function axisOf(header: Readonly<Record<string, unknown>>, key: string, axis: number): unknown {
  const tensor = header[key] ?? header[`${VAE_PREFIX}${key}`];
  return isRecord(tensor) && Array.isArray(tensor.shape) ? tensor.shape[axis] : undefined;
}

/**
 * Whether the parsed JSON of a safetensors header (a VAE file, or a checkpoint that holds one) belongs to a VAE that writes four
 * channels. A header of anything else, or with no such tensor, says no.
 */
export function writesAlpha(header: unknown): boolean {
  return (
    isRecord(header) &&
    CHANNEL_TENSORS.some(({ key, axis }) => axisOf(header, key, axis) === RGBA_CHANNELS)
  );
}
