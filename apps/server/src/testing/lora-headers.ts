import { indexRange, loraPair, safetensorsHeader } from '@onart/core/testing';

/** `lora_A` / `lora_B` of one square adapted module: `[rank, in]` and `[in, rank]`. */
const square = (path: string, rank: number, inDim: number) => loraPair(path, rank, [inDim, inDim]);

/** What `qwenHeader` varies: block count, input size and the trainer's key prefix. */
interface QwenOptions {
  blocks?: number;
  inDim?: number;
  prefix?: string;
  metadata?: Record<string, string>;
}

/** A LoRA header of the Qwen-Image shape: `transformer_blocks.N.attn.to_q`. */
export const qwenHeader = ({
  blocks = 32,
  inDim = 4096,
  prefix = 'diffusion_model.',
  metadata,
}: QwenOptions = {}): Record<string, unknown> =>
  safetensorsHeader(
    indexRange(blocks).flatMap((index) => [
      ...square(`${prefix}transformer_blocks.${String(index)}.attn.to_q`, 32, inDim),
      ...square(`${prefix}transformer_blocks.${String(index)}.img_mlp.net.0.proj`, 32, inDim),
    ]),
    metadata,
  );

/** The same LoRA as kohya writes it: flattened keys, `lora_down` / `lora_up`. */
export const kohyaQwenHeader = (): Record<string, unknown> =>
  safetensorsHeader(
    indexRange(32).flatMap((index) => {
      const block = `lora_unet_transformer_blocks_${String(index)}`;
      return [
        [`${block}_attn_to_q.lora_down.weight`, [16, 4096]],
        [`${block}_attn_to_q.lora_up.weight`, [4096, 16]],
        [`${block}_img_mlp_net_0_proj.lora_down.weight`, [16, 4096]],
      ] as [string, number[]][];
    }),
  );

/** A Krea 2 LoRA header: `attn.to_gate`, `text_fusion`, 28 blocks of width 3072. */
export const kreaHeader = (): Record<string, unknown> =>
  safetensorsHeader([
    ...indexRange(28).flatMap((index) => [
      ...square(`transformer.transformer_blocks.${String(index)}.attn.to_q`, 32, 3072),
      ...square(`transformer.transformer_blocks.${String(index)}.attn.to_gate`, 32, 3072),
    ]),
    ...square('transformer.text_fusion.layerwise_blocks.0.attn.to_q', 32, 3072),
  ]);

/** A FLUX.2 LoRA header: 48 `single_blocks`, width 6144. */
export const fluxHeader = (): Record<string, unknown> =>
  safetensorsHeader(
    indexRange(48).flatMap((index) =>
      square(`diffusion_model.single_blocks.${String(index)}.linear1`, 256, 6144),
    ),
  );

/** A header of the stub model's LoRA shape (4 blocks, input size 64). */
export const stubHeader = (): Record<string, unknown> =>
  safetensorsHeader(
    indexRange(4).flatMap((index) => square(`stub_blocks.${String(index)}.mix`, 8, 64)),
  );
