import { w } from '../../shared/i18n/index.ts';

import type { EnginePart, EnvironmentStatus } from '@onart/contracts';

/** What an update moved, as a short fact, by part (exhaustive over the contract's parts). */
const partWord = (part: Exclude<EnginePart, 'comfyui'>): string =>
  w().web.entities.environment.parts[part];

/**
 * The line that tells an engine install or update ended, from the status that settled it: «Рушій встановлено: ComfyUI v0.44.2»,
 * or for an update the move it made: «Рушій оновлено: ComfyUI v0.40.0 → v0.44.2», with the other parts it moved after it
 * («…, пакети»); an update that left ComfyUI where it was names only those («Рушій оновлено: пакети»). Null for a status that is
 * not an installed engine.
 */
export function engineEndedText(status: EnvironmentStatus): string | null {
  if (status.state !== 'installed') {
    return null;
  }
  const words = w().web.entities.environment;
  const { updated } = status;
  if (updated === undefined) {
    return words.engineInstalled(status.version);
  }
  const comfy = updated.which.includes('comfyui')
    ? [`ComfyUI ${updated.from} → ${updated.to}`]
    : [];
  const others = updated.which.flatMap((part) => (part === 'comfyui' ? [] : [partWord(part)]));
  return words.engineUpdated([...comfy, ...others].join(', '));
}
