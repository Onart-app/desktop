import { ManifestLorasSchema } from '@onart/contracts';
import { qwenImage21Loras } from '@onart/contracts/fixtures/qwen-image-2-1';

import type { ManifestLoras } from '@onart/contracts';

/**
 * A manifest `loras` block of the Qwen-like shape (32 blocks, input size
 * 4096, the Krea-2 and FLUX.2 markers forbidden), for a fake model: the Qwen-Image 2.1 fixture's
 * patterns under a fake base model. The real manifest's block is the same patterns;
 * `apps/server`'s catalog test runs the real one on real files.
 */
export const FAKE_LORAS: ManifestLoras = ManifestLorasSchema.parse({
  max: 3,
  strength: qwenImage21Loras.strength,
  match: {
    ...qwenImage21Loras.match,
    metadata: { ss_base_model_version: ['fake_base_2'], base_model: ['fake/base-model-2'] },
  },
});

/** One tensor entry of a safetensors header (offsets are not read). */
const tensor = (shape: number[]) => ({ dtype: 'F32', shape, data_offsets: [0, 0] });

/** A header object from `[key, shape]` pairs and optional `__metadata__`. */
export const safetensorsHeader = (
  entries: readonly (readonly [string, number[]])[],
  metadata?: Record<string, string>,
): Record<string, unknown> => ({
  ...(metadata === undefined ? {} : { __metadata__: metadata }),
  ...Object.fromEntries(entries.map(([key, shape]) => [key, tensor(shape)])),
});

/** `[rank, in]` and `[out, rank]` for one adapted module under `lora_A` / `lora_B`. */
export const loraPair = (
  path: string,
  rank: number,
  [inDim, outDim]: readonly [number, number],
  names: readonly [string, string] = ['lora_A.weight', 'lora_B.weight'],
): [string, number[]][] => [
  [`${path}.${names[0]}`, [rank, inDim]],
  [`${path}.${names[1]}`, [outDim, rank]],
];

/** `0 .. count - 1`. */
export const indexRange = (count: number): number[] =>
  Array.from({ length: count }, (_, index) => index);

/** Options of `qwenLikeHeader`. */
interface QwenLikeOptions {
  /** Block count (32 for the 2.x architecture, 60 for 1.x / 2512 / Edit). */
  blocks?: number;
  /** Input size of the attention projections (4096 for 2.x, 3072 for 1.x). */
  inDim?: number;
  /** Key prefix of the trainer: `diffusion_model.` (ai-toolkit), `transformer.`, or none. */
  prefix?: string;
  rank?: number;
  /** Which blocks carry tensors (default every block). */
  only?: readonly number[];
  metadata?: Record<string, string>;
}

/** A LoRA header of the Qwen-Image shape: `transformer_blocks.N.attn.to_q` and `img_mlp`. */
export function qwenLikeHeader(options: QwenLikeOptions = {}): Record<string, unknown> {
  const { blocks = 32, inDim = 4096, prefix = 'diffusion_model.', rank = 32 } = options;
  const entries = (options.only ?? indexRange(blocks)).flatMap((index) => {
    const block = `${prefix}transformer_blocks.${String(index)}`;
    return [
      ...loraPair(`${block}.attn.to_q`, rank, [inDim, inDim]),
      ...loraPair(`${block}.attn.to_k`, rank, [inDim, inDim]),
      ...loraPair(`${block}.img_mlp.net.0.proj`, rank, [inDim, inDim * 3]),
    ];
  });
  return safetensorsHeader(entries, options.metadata);
}

/** The same LoRA as a kohya file writes it: flattened keys, `lora_down` / `lora_up`. */
export function kohyaQwenLikeHeader(blocks = 32): Record<string, unknown> {
  const entries = indexRange(blocks).flatMap((index) => {
    const block = `lora_unet_transformer_blocks_${String(index)}`;
    const names = ['lora_down.weight', 'lora_up.weight'] as const;
    return [
      ...loraPair(`${block}_attn_to_q`, 16, [4096, 4096], names),
      ...loraPair(`${block}_img_mlp_net_0_proj`, 16, [4096, 12_288], names),
    ];
  });
  return safetensorsHeader(entries);
}

/** A Krea 2 LoRA header: `attn.to_gate`, `ff.gate/up/down`, `text_fusion`. */
export function krea2LikeHeader(): Record<string, unknown> {
  const entries = indexRange(28).flatMap((index) => {
    const block = `transformer.transformer_blocks.${String(index)}`;
    return [
      ...loraPair(`${block}.attn.to_q`, 32, [3072, 3072]),
      ...loraPair(`${block}.attn.to_gate`, 32, [3072, 3072]),
      ...loraPair(`${block}.ff.gate`, 32, [3072, 9216]),
    ];
  });
  entries.push(
    ...loraPair('transformer.text_fusion.layerwise_blocks.0.attn.to_q', 32, [3072, 3072]),
    ...loraPair('transformer.img_in', 32, [64, 3072]),
  );
  return safetensorsHeader(entries);
}

/** A FLUX.2 LoRA header: `single_blocks`, modulation, diffusers double blocks. */
export function flux2LikeHeader(): Record<string, unknown> {
  const entries = [
    ...indexRange(48).flatMap((index) =>
      loraPair(`diffusion_model.single_blocks.${String(index)}.linear1`, 256, [6144, 18_432]),
    ),
    ...loraPair('diffusion_model.double_stream_modulation_img.lin', 256, [6144, 36_864]),
    ...indexRange(8).flatMap((index) =>
      loraPair(
        `transformer.transformer_blocks.${String(index)}.attn.add_q_proj`,
        256,
        [6144, 6144],
      ),
    ),
  ];
  return safetensorsHeader(entries);
}

/** A header that is valid JSON but lists no tensors. */
export const emptyHeader = (metadata?: Record<string, string>): Record<string, unknown> =>
  safetensorsHeader([], metadata);
