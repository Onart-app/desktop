import { w } from '../../shared/i18n/index.ts';

import type { MemoryRole } from '@onart/contracts';

const words = () => w().web.entities.memory.failure;

/** A failed row's way out beside its cause: the label and the settings part it opens («Моделі» → `models`, «Асистент» → `llm`). */
export interface FailureLink {
  label: string;
  section: 'models' | 'llm';
}

/** The words of a failed load by its code (the engine's own line is English; the window says this instead). */
const failureWords = (): Readonly<Record<string, string>> => ({
  UNCONFIRMED: w().web.entities.memory.failure.unanswered,
  MODEL_FILES: w().web.shared.lib.engineWords.modelFilesMissingShort,
});

/**
 * A failure's cause in the window's words: the code's own, else read from the line the engine (or the helper) gave
 * («out of memory» is «мало памʼяті», a CUDA fault «помилка CUDA»), else «збій рушія» («збій» for the helper: the core gives
 * every helper failure one code, so the code says nothing). Short enough to stand whole on line 2 with the link beside it (42
 * characters on the phone), and never a vague «помилка».
 */
export function failureWord(error: { code: string; message: string }, role?: MemoryRole): string {
  const own = role === 'llm' ? undefined : failureWords()[error.code];
  if (own !== undefined) {
    return own;
  }
  if (/out of memory|\boom\b/i.test(error.message)) {
    return words().lowMemory;
  }
  if (/cuda/i.test(error.message)) {
    return words().cuda;
  }
  return role === 'llm' ? w().web.entities.memory.state.failed : words().engine;
}

/**
 * The settings part a failed row links to: the helper's «Асистент», every model's section (the files may be the cause), whose link
 * reads «Моделі», short because the row's second line and the link share a 42-character budget.
 */
export function failureLink(role: MemoryRole): FailureLink {
  return role === 'llm'
    ? { label: w().common.assistant, section: 'llm' }
    : { label: words().models, section: 'models' };
}
