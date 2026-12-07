import { AnonymousRefusalSchema } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { refusalData } from '../../shared/lib/index.ts';

import type { AnonymousStatus } from '@onart/contracts';

/** What an end of the anonymous session does first: nothing (no session), end at once (nothing to lose), or ask once with the count. */
export type EndDecision = { kind: 'none' } | { kind: 'end' } | { kind: 'ask'; unsaved: number };

/**
 * The decision of an end: with frames not kept, one question; with none, the session ends at once; with no
 * session (another device ended it first) there is nothing to do.
 */
export function endDecision(status: Pick<AnonymousStatus, 'active' | 'unsaved'>): EndDecision {
  if (!status.active) {
    return { kind: 'none' };
  }
  return status.unsaved > 0 ? { kind: 'ask', unsaved: status.unsaved } : { kind: 'end' };
}

/**
 * The one question of an end: «Завершити сеанс? Усі 3 зображення буде видалено назавжди» (a no-break space keeps the number
 * with its noun); a single picture is «Зображення буде видалено назавжди», since «усі» needs several.
 */
export function endQuestion(unsaved: number): string {
  return w().web.entities.workspace.anonymous.endQuestion(
    unsaved,
    w().web.shared.lib.plural.image(unsaved),
  );
}

/** The count of frames a refused `anonymous.end` names (`CONFLICT`, `details.reason: 'unsaved'`), or null for any other failure. */
export function unsavedOfRefusal(error: unknown): number | null {
  const parsed = AnonymousRefusalSchema.safeParse(refusalData(error));
  return parsed.success && parsed.data.reason === 'unsaved' ? parsed.data.unsaved : null;
}

/** Whether a refused `anonymous.end` says the session is over and only its folder stayed (`CONFLICT`, `details.reason: 'folder'`). */
export function folderLeftOfRefusal(error: unknown): boolean {
  const parsed = AnonymousRefusalSchema.safeParse(refusalData(error));
  return parsed.success && parsed.data.reason === 'folder';
}
