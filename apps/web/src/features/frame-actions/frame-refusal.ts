import { w } from '../../shared/i18n/index.ts';
import {
  ActRefused,
  conflictLine,
  DEAD_REASONS,
  errorCode,
  errorReason,
  isEngineMissingError,
  refusalData,
  refusalToast,
} from '../../shared/lib/index.ts';

import { DOOR_REFUSAL, FramesMoveRefusedSchema, FramesPurgeRefusedSchema } from '@onart/contracts';

import { noModelWord } from '../../entities/helpers/index.ts';
import { whitenWords } from './act-refusal.ts';

import type { FrameId } from '@onart/contracts';

/** Whether the studio refused a frame act (`frames.move`, `frames.trash`) because a job reads the frame (`CONFLICT`, reason `in-use`). */
export function isFrameInUse(error: unknown): boolean {
  return errorReason(error) === 'in-use';
}

/**
 * The frames a refused purge or project delete says lie on a drive that is not there (`details.ids` of the typed `unreachable`
 * conflict); null for any other refusal.
 */
export function unreachableIds(error: unknown): readonly FrameId[] | null {
  const refused = lostIds(error);
  return refused?.reason === 'unreachable' ? refused.ids : null;
}

/** Why a refused purge cannot take frames now: their drive is not there or did not answer, their move waits, a job reads them. */
export type LostReason = 'unreachable' | 'unreadable' | 'unsettled' | 'in-use';

/**
 * The frames a refused purge says it cannot take now, and why (`LostReason`: `unreachable` their drive is not there, `unreadable` it
 * did not answer, `unsettled` their move waits to be put back on a drive that is there, `in-use` a job reads them); null for any other
 * refusal.
 */
export function lostIds(
  error: unknown,
): { readonly reason: LostReason; readonly ids: readonly FrameId[] } | null {
  const data = refusalData(error);
  const purge = FramesPurgeRefusedSchema.safeParse(data);
  if (purge.success) {
    const { reason, ids } = purge.data;
    return reason === 'not-trashed' || reason === 'reachable' ? null : { reason, ids };
  }
  const busy = FramesMoveRefusedSchema.safeParse(data);
  return busy.success && busy.data.reason === 'in-use'
    ? { reason: 'in-use', ids: busy.data.ids }
    : null;
}

/** How many frames of the refused call a job reads (`details.ids` of the typed `in-use` conflict); null when the refusal does not say. */
function inUseCount(error: unknown): number | null {
  const parsed = FramesMoveRefusedSchema.safeParse(refusalData(error));
  return parsed.success ? parsed.data.ids.length : null;
}

/**
 * What «У кошик» says when it moved nothing: a refusal `conflictLine` words (a job reads the frame, the gallery moves, a drive is not
 * there, a move waits) in its own words; for a batch (`total` frames) the `in-use` one says how many a job reads (the studio refuses
 * the whole call then); any other failure the plain line.
 */
export function trashFailureText(error: unknown, total: number): string {
  const words = conflictLine(errorReason(error));
  if (words === undefined) {
    return w().web.features.frameActions.trashFailed;
  }
  const busy = isFrameInUse(error) ? inUseCount(error) : null;
  return total > 1 && busy !== null ? w().web.features.frameActions.inWork(busy, total) : words;
}

/** {@link trashFailureText} as a toast: a refusal `conflictLine` words only answers the press, the plain line is a failure. */
export function trashFailureToast(error: unknown, total: number) {
  const text = trashFailureText(error, total);
  return refusalToast(conflictLine(errorReason(error)) === undefined ? null : text, text);
}

/**
 * Runs a flip of the history that puts `total` frames in the trash: a refusal `conflictLine` words is told in the user's words, any
 * other failure goes on as it came.
 */
export async function trashFlip(total: number, trash: () => Promise<void>): Promise<void> {
  try {
    await trash();
  } catch (error) {
    if (conflictLine(errorReason(error)) !== undefined) {
      throw new ActRefused(trashFailureText(error, total));
    }
    throw error;
  }
}

/** What a batch «У кошик» says when it failed after `went` of `total` frames had gone: the rest stayed where they were. */
export function trashPartialText(went: number, total: number): string {
  return w().web.features.frameActions.inTrash(went, total);
}

/** The window's own refusal of a procedure for want of the engine: an `ActRefused` of its own type, so no caller compares words. */
export class EngineMissingRefused extends ActRefused {
  constructor() {
    super(w().web.shared.lib.engineWords.engineMissing);
    this.name = 'EngineMissingRefused';
  }
}

/**
 * Whether a procedure was refused for want of the engine: the window's own check before sending ({@link EngineMissingRefused}) or the
 * studio's door (`ENGINE_UNAVAILABLE`). Both are said by `toastEngineMissing`, with its way out.
 */
export function isEngineMissingRefusal(error: unknown): boolean {
  return error instanceof EngineMissingRefused || isEngineMissingError(error);
}

/** What a procedure says when it could not be queued and nothing names the cause: the plain line. */
const procedureQueueFailed = (): string => w().web.features.frameActions.queueFailed;

/**
 * What the studio's typed refusal of a procedure says (`details.reason`), in the words the menu's disabled row uses: no model of the kind
 * installed (`no-helper`: «Немає моделі»), nothing to whiten (`nothing-to-whiten`, by its `ground`: «Фон уже білий», «Немає білого фону»); null for any other cause.
 */
export function procedureRefusalWords(error: unknown): string | null {
  const reason = errorReason(error);
  if (reason === DOOR_REFUSAL.noHelper) {
    return noModelWord();
  }
  if (reason !== DOOR_REFUSAL.nothingToWhiten) {
    return null;
  }
  const data = refusalData(error);
  const ground = typeof data === 'object' && data !== null && 'ground' in data ? data.ground : null;
  return ground === 'white-already'
    ? whitenWords()['white-already'].meta
    : whitenWords()['not-white'].meta;
}

/**
 * What a refused procedure (`postprocess.run`) says, in words that already exist: the missing engine (an `ActRefused` of
 * `useRunProcedure`) in its own words, the typed refusals of an act that cannot act (`procedureRefusalWords`), a frame the studio no longer has («Цього вже немає»); any other cause keeps the plain line. The files
 * a procedure lacks are worded with their download by `useMissingFilesToast`. Those only answer the press; the plain line is a failure.
 */
export function procedureRefusalToast(error: unknown) {
  if (error instanceof ActRefused) {
    return refusalToast(error.message, procedureQueueFailed());
  }
  return refusalToast(
    procedureRefusalWords(error) ?? (errorCode(error) === 'NOT_FOUND' ? DEAD_REASONS.gone : null),
    procedureQueueFailed(),
  );
}
