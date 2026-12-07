import { SKIP_REFUSAL } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { errorCode, errorReason, refusalToast } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { JobId } from '@onart/contracts';

/** The words of a refusal of `jobs.skip`, by its typed reason; none for a reason this build does not know. */
function skipRefusalWords(error: unknown): string | null {
  const reason = errorReason(error);
  if (errorCode(error) !== 'CONFLICT' || reason === null) {
    return null;
  }
  const words = w().web.features.queueActions.skipRefused;
  const table: Readonly<Record<string, string>> = {
    [SKIP_REFUSAL.notRunning]: words.notRunning,
    [SKIP_REFUSAL.notSampling]: words.notSampling,
    [SKIP_REFUSAL.tooEarly]: words.tooEarly,
    [SKIP_REFUSAL.lastStep]: words.lastStep,
  };
  return table[reason] ?? null;
}

/**
 * Ends a running frame early (`jobs.skip`): the engine stops at the end of the step in flight and the frame is finished from the steps done,
 * so a success says nothing (the frame arrives as any other). A refusal the studio words by its reason (the step window moved while the press
 * was on its way) is a toast of plain words; any other failure is a failed toast.
 */
export async function skipOnServer(client: StudioClient, id: JobId): Promise<void> {
  try {
    await client.jobs.skip({ id });
  } catch (error) {
    showToast(refusalToast(skipRefusalWords(error), w().web.features.queueActions.skipFailed));
  }
}
