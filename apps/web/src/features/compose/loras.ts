import { f } from '../../shared/i18n/index.ts';
import { clamp } from '../../shared/lib/index.ts';

import type { LoraSetting } from './profiles.ts';

/**
 * The strength range of a LoRA, until `models.list` carries the manifest's own (`loras.strength`): the
 * widest one a manifest uses today. The studio checks the real range at submit and answers with an error.
 */
export const LORA_STRENGTH = { min: -2, max: 2, step: 0.05, start: 1 } as const;

/**
 * The LoRAs after the menu's choice changed to `names`: the ones still chosen keep their strength, a new
 * one starts at the default strength, the order is the order of `names`.
 */
export function syncLoras(
  current: readonly LoraSetting[],
  names: readonly string[],
): LoraSetting[] {
  return names.map((name) => ({
    name,
    strength: current.find((lora) => lora.name === name)?.strength ?? LORA_STRENGTH.start,
  }));
}

/**
 * `strength` moved by `steps` wheel notches (up is positive) of 0.05, inside the range. A typed value
 * off that grid (`0,77`) keeps its offset: the notch moves it by 0.05, it is not snapped back.
 */
export function nudgeStrength(strength: number, steps: number): number {
  const moved = strength + steps * LORA_STRENGTH.step;
  return Number(clamp(moved, LORA_STRENGTH.min, LORA_STRENGTH.max).toFixed(2));
}

/** A strength as the chip shows it: the language's decimal separator, a true minus U+2212 («−0,05»), always two decimals («0,75», «1,00»), so the chip keeps its width. */
export function formatStrength(strength: number): string {
  return f()
    .fixed(Number(strength.toFixed(2)) + 0, 2)
    .replace('-', '\u2212');
}

/**
 * A strength typed into a chip: a decimal comma or point, a sign of + - or U+2212, kept inside the range at 0.01 precision
 * (`0,77` stays 0.77, `0,774` → 0.77); null when it is not a number, so the chip keeps what it had.
 */
export function parseStrength(text: string): number | null {
  const cleaned = text.trim().replace(',', '.').replace('\u2212', '-');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(cleaned)) {
    return null;
  }
  return Number(clamp(Number(cleaned), LORA_STRENGTH.min, LORA_STRENGTH.max).toFixed(2)) || 0;
}

/** A LoRA file name without its folder and extension: how a chip or a profile's page reads a LoRA the catalog has not (yet) listed. */
export const loraStem = (name: string): string =>
  (name.split(/[\\/]/).pop() ?? name).replace(/\.[^.]+$/, '');
