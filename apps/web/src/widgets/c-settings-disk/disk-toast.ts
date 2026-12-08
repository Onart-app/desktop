import { UNDO_WINDOW_MS } from '@onart/contracts';

import { sumBytes } from '../../entities/storage/index.ts';
import {
  brokenNote,
  refusedToast,
  UNDO_TOAST_MS,
  undoRefusalText,
} from '../../features/model-delete/index.ts';
import { f, w } from '../../shared/i18n/index.ts';
import {
  ActEnded,
  ActRefused,
  conflictLine,
  DEAD_REASONS,
  errorCode,
  errorReason,
  refusalLineToast,
  refusalToast,
} from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { Back, Went } from './disk-delete.ts';
import type { StorageItem } from '@onart/contracts';

/** The toast of a row the studio refused to delete: its typed reason in his words (an engine build, a collection), else the catalogs' own words; never the studio's text. */
export function refusalOf(item: StorageItem, error: unknown) {
  const words = w().web.widgets.cSettingsDisk.refusals;
  if (item.free?.via === 'engine-build' || item.free?.via === 'engine-cache') {
    return refusalLineToast(error, {
      codes: { NOT_FOUND: words.failed },
      reasons: { 'in-use': words.inUse, busy: words.busy, 'not-ours': words.notOurs },
    });
  }
  if (item.free?.via === 'project') {
    return refusalToast(conflictLine(errorReason(error)), words.failed);
  }
  return refusedToast(error, null);
}

/** The toast's text: how many went and what they weighed, then what to know (the models that stop, a collection in the trash, his files left in a build). */
function textOf(went: readonly Went[]): string {
  const words = w().web.widgets.cSettingsDisk;
  const bytes = sumBytes(went);
  const kept = went.reduce((sum, one) => sum + one.kept, 0);
  return [
    words.deleted(went.length, f().gb(bytes)),
    brokenNote(
      went.flatMap((one) => one.broken),
      'file',
    )?.text,
    went.some((one) => one.project) ? words.trashNote : undefined,
    kept > 0 ? words.keptFiles(kept) : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(' | ');
}

/** Brings back every part still left; one that cannot come back does not stop the others, and the first failure is the row's refusal. */
async function undoAll(left: Back[]): Promise<void> {
  let failure: unknown;
  for (const back of [...left]) {
    try {
      await back.undo();
      left.splice(left.indexOf(back), 1);
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure !== undefined) {
    throw errorCode(failure) === 'NOT_FOUND'
      ? new ActEnded(DEAD_REASONS.expired)
      : new ActRefused(undoRefusalText(failure));
  }
}

/**
 * The one toast of what a delete of several rows did. With a part that can come back (a hold of the model deletes, a collection with its frames) it carries «Скасувати», which brings every such part back
 * (`left` keeps the ones a failed undo has not brought back yet), and a redo that deletes them again; an engine build has no way back, so a delete of builds alone is a plain toast.
 */
export function sayDeleted(went: readonly Went[]): void {
  const backs = went.flatMap((one) => (one.back === null ? [] : [one.back]));
  const text = textOf(went);
  if (backs.length === 0) {
    showToast({ text });
    return;
  }
  const left: Back[] = [...backs];
  showToast({
    text,
    mark: 'trash',
    undo: () => undoAll(left),
    redo: async () => {
      for (const back of backs) {
        await back.redo();
      }
      left.splice(0, left.length, ...backs);
    },
    ...(backs.every((back) => back.holds) ? { expires: Date.now() + UNDO_WINDOW_MS } : {}),
    ttl: UNDO_TOAST_MS,
  });
}
