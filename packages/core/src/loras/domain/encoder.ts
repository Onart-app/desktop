import type { LoraHeader } from './header.ts';

/**
 * The key prefixes a trainer gives the text-encoder half of a LoRA, in every naming the engine loads (`comfy/lora.py`): kohya
 * (`lora_te_`, `lora_te1_`, `lora_te2_`, `lora_prior_te_`), diffusers / PEFT (`text_encoder.`, `text_encoder_2.`), the engine's own
 * (`text_encoders.`, `clip_l.`, `clip_g.`) and OneTrainer (`t5xxl.`).
 */
const ENCODER_KEY = /^(lora_te\d*_|lora_prior_te_|text_encoders?(_\d+)?\.|clip_[lg]\.|t5xxl\.)/;

/** Whether the file holds text-encoder tensors: a LoRA made with its text encoder trained, whose half a model-only loader drops. */
export function hasEncoderHalf(header: LoraHeader): boolean {
  return header.tensors.some((tensor) => ENCODER_KEY.test(tensor.key));
}
