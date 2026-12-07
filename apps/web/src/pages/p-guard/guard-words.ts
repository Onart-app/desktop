import { w } from '../../shared/i18n/index.ts';
import { formatDuration } from '../../shared/lib/index.ts';

import type { UnlockOutcome } from '../../shared/api/index.ts';

/** «Забагато спроб. Спробуйте через 20s» (or 2m 5s): the wait after many wrong tries, said plainly. */
export function waitLine(seconds: number): string {
  return w().web.pages.pGuard.wait(formatDuration(seconds));
}

/** The line under the field for a refused outcome; `seconds` is what is left of a wait. */
export function refusalLine(
  outcome: Exclude<UnlockOutcome, { ok: true }>,
  seconds: number,
): string {
  if (outcome.reason === 'wait') {
    return waitLine(seconds);
  }
  return outcome.reason === 'wrong-password'
    ? w().web.pages.pGuard.wrong
    : w().common.backendSilent;
}
