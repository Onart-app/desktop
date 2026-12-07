/**
 * Prefixes a LoRA trainer puts before the model's own key path, tried in this order; the
 * first that matches is removed (research/11): ComfyUI-native / ai-toolkit
 * (`diffusion_model.`), diffusers (`transformer.`, `unet.`), PEFT (`base_model.model.`, the old
 * script's `unet.base_model.model.`), kohya (`lora_unet_`), OneTrainer (`lora_transformer_`)
 * and SimpleTuner LyCORIS (`lycoris_`): every form `comfy/lora.py` maps to a model key.
 */
const KEY_PREFIXES = [
  'unet.base_model.model.',
  'base_model.model.',
  'diffusion_model.',
  'transformer.',
  'unet.',
  'lora_unet_',
  'lora_transformer_',
  'lycoris_',
] as const;

/** Prefixes after which the key path is written with `_` instead of `.` (kohya, OneTrainer, LyCORIS). */
const UNDERSCORE_PREFIXES: readonly string[] = ['lora_unet_', 'lora_transformer_', 'lycoris_'];

/**
 * Module names that contain `_` themselves, so the kohya path keeps them whole. Kohya
 * flattens `transformer_blocks.0.attn.to_q` to `transformer_blocks_0_attn_to_q`; ComfyUI
 * undoes it by looking each flattened name up in the model's own key list (`comfy/lora.py`),
 * and a pure function has no such list, so these names stand in for it. Any other `_` is a
 * path separator. A model with another compound name adds it here.
 */
const COMPOUND_NAMES: readonly (readonly string[])[] = [
  ['single', 'transformer', 'blocks'],
  ['transformer', 'blocks'],
  ['single', 'blocks'],
  ['double', 'blocks'],
  ['layerwise', 'blocks'],
  ['refiner', 'blocks'],
  ['text', 'fusion'],
  ['final', 'layer'],
  ['to', 'add', 'out'],
  ['add', 'q', 'proj'],
  ['add', 'k', 'proj'],
  ['add', 'v', 'proj'],
  ['to', 'q'],
  ['to', 'k'],
  ['to', 'v'],
  ['to', 'out'],
  ['to', 'gate'],
  ['img', 'mlp'],
  ['txt', 'mlp'],
  ['img', 'mod'],
  ['txt', 'mod'],
  ['img', 'in'],
  ['txt', 'in'],
  ['time', 'in'],
  ['guidance', 'in'],
  ['gate', 'up'],
  ['gate', 'layer'],
];

/**
 * Turns a kohya / LyCORIS flattened path (`transformer_blocks_0_attn_to_q`) back into a
 * dotted one (`transformer_blocks.0.attn.to_q`): tokens split at `_`, the longest known
 * compound name kept whole, every other join becomes `.`.
 */
function dottedPath(flat: string): string {
  const tokens = flat.split('_');
  const segments: string[] = [];
  for (let index = 0; index < tokens.length;) {
    const compound = COMPOUND_NAMES.find((name) =>
      name.every((word, offset) => tokens[index + offset] === word),
    );
    const length = compound?.length ?? 1;
    segments.push(tokens.slice(index, index + length).join('_'));
    index += length;
  }
  return segments.join('.');
}

/**
 * Normalises a safetensors tensor key so one `LoraMatch` pattern covers every trainer's
 * naming. Rules, in order:

 * 1. Remove one leading prefix (see `KEY_PREFIXES`). Bare keys (`transformer_blocks.0…`, the DiffSynth / ModelScope style) are
 *    already normal. Only one prefix goes, so `transformer.transformer_blocks…` keeps its
 *    `transformer_blocks`.
 * 2. After `lora_unet_` / `lycoris_` the path is flattened with `_` (kohya). The part up to
 *    the first `.` (the module path; what follows is the tensor suffix such as
 *    `.lora_down.weight` or `.alpha`) is turned back into dotted form by splitting at `_`,
 *    keeping known compound names (`transformer_blocks`, `to_q`, `img_mlp`, …) whole.
 *    A compound name the table lacks comes out split, so a pattern should not depend on one.

 * Example: `lora_unet_transformer_blocks_0_attn_to_q.lora_down.weight` →
 * `transformer_blocks.0.attn.to_q.lora_down.weight`. Suffixes (`lora_A.weight`,
 * `lora_A.default.weight`, `lora.down.weight`, `lora_down.weight`) are not rewritten; a
 * pattern lists the ones it accepts.
 */
export function normalizeLoraKey(key: string): string {
  const prefix = KEY_PREFIXES.find((candidate) => key.startsWith(candidate));
  if (prefix === undefined) {
    return key;
  }
  const rest = key.slice(prefix.length);
  if (!UNDERSCORE_PREFIXES.includes(prefix)) {
    return rest;
  }
  const dot = rest.indexOf('.');
  return dot === -1 ? dottedPath(rest) : `${dottedPath(rest.slice(0, dot))}${rest.slice(dot)}`;
}
