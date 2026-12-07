import { creditStateOf, DOOR_REFUSAL } from '@onart/contracts';

import { noRoomText } from '../../entities/memory/index.ts';

import { creditWords, errorCode, errorReason, refusalData } from '../../shared/lib/index.ts';
import { w } from '../../shared/i18n/index.ts';

/** What a browser calls a request that never reached the backend (Chromium, Safari, Firefox). */
const NETWORK_FAILURE = /^(failed to fetch|load failed|networkerror)/i;

/** Whether the call never reached the backend: the browser's own network error, itself or as the cause of the client's. */
export function lostBackend(error: unknown): boolean {
  const failed = (one: unknown): boolean =>
    one instanceof TypeError && NETWORK_FAILURE.test(one.message);
  return failed(error) || (error instanceof Error && failed(error.cause));
}

/**
 * The code of a studio answer whose JSON body reached the page as the error's message (a refusal from outside the API, such as a
 * PC-only door a guest met), or null when the message is not such a body.
 */
function codeInMessage(error: unknown): string | null {
  if (!(error instanceof Error) || !error.message.trimStart().startsWith('{')) {
    return null;
  }
  try {
    const body: unknown = JSON.parse(error.message);
    return errorCode(body) ?? 'unknown';
  } catch {
    // not JSON after all: the message is shown as it is
    return null;
  }
}

/** What a toast says when the language model is already working (✦ and «Промт із зображення» share one job at a time). */
export const helperBusy = (): string => w().web.features.compose.helper.busy;

/** The refusals of a generating door for lack of the engine (`ENGINE_UNAVAILABLE`, `details.reason`): none, or the engine is not installed, or it is being installed. */
export type EngineRefusal =
  typeof DOOR_REFUSAL.engineMissing | typeof DOOR_REFUSAL.engineInstalling;

/**
 * The reason a generating door refused at once for lack of the engine, from the typed `details.reason` of an `ENGINE_UNAVAILABLE`
 * error (never its English line), or null for any other failure.
 */
export function engineRefusal(error: unknown): EngineRefusal | null {
  if (errorCode(error) !== 'ENGINE_UNAVAILABLE') {
    return null;
  }
  const reason = errorReason(error);
  return reason === DOOR_REFUSAL.engineMissing || reason === DOOR_REFUSAL.engineInstalling
    ? reason
    : null;
}

/** Why the studio's own llama-server cannot answer a call (`LLM_UNAVAILABLE` `details.reason`). */
type HelperReason = 'no-model' | 'failed' | 'no-engine' | 'not-loaded';

/** The words of each reason: the user fixes all three in the «Асистент» section. */
const helperReasons = (): Readonly<Record<HelperReason, string>> => ({
  'no-model': w().web.features.compose.helper.noModel,
  failed: w().web.features.compose.helper.failed,
  'no-engine': w().web.features.compose.helper.noEngine,
  'not-loaded': w().web.features.compose.helper.notLoaded,
});

/** The reasons that only answer a press (the user picks a model, or loads it, and presses again): their toasts carry no error mark. */
const HELPER_ANSWERS: ReadonlySet<HelperReason> = new Set(['no-model', 'not-loaded']);

/**
 * The reason an `LLM_UNAVAILABLE` error carries in its typed `details` (the studio runs the model itself and has none picked, could not
 * start it, or has no engine), or null for any other failure — and for today's `unreachable` / `timeout` of another server.
 */
export function helperReason(error: unknown): HelperReason | null {
  if (errorCode(error) !== 'LLM_UNAVAILABLE' || typeof error !== 'object' || error === null) {
    return null;
  }
  const data = refusalData(error);
  const reason: unknown =
    typeof data === 'object' && data !== null && 'reason' in data ? data.reason : null;
  return reason === 'no-model' ||
    reason === 'failed' ||
    reason === 'no-engine' ||
    reason === 'not-loaded'
    ? reason
    : null;
}

/** What a toast says about an unavailable helper: the reason's words when the studio gave one, else the helper's unreachable line. */
function unavailableText(error: unknown): string {
  const reason = helperReason(error);
  return reason === null ? w().web.features.compose.helper.unreachable : helperReasons()[reason];
}

/** A toast about a call that did not go through: its words, and whether it is a failure (the bell keeps its row) or only an answer to a press. */
export interface ErrorToast {
  readonly text: string;
  readonly failed: boolean;
}

/**
 * The toast of an unavailable helper: {@link unavailableText}, marked `failed` unless the reason is one the user answers with a press
 * (no model picked, not in memory).
 */
export function unavailableToast(error: unknown): ErrorToast {
  const reason = helperReason(error);
  return { text: unavailableText(error), failed: reason === null || !HELPER_ANSWERS.has(reason) };
}

/** The words of a refusal the studio sent by code and, where it has them, by `details.reason`; each is an answer, not a failure. */
const codeAnswers = (): Readonly<Record<string, string | Readonly<Record<string, string>>>> => ({
  ENGINE_UNAVAILABLE: {
    [DOOR_REFUSAL.engineMissing]: w().web.shared.lib.engineWords.engineMissing,
    [DOOR_REFUSAL.engineInstalling]: w().web.shared.lib.engineWords.engineInstalling,
  },
  CONFLICT: { [DOOR_REFUSAL.updating]: w().web.shared.lib.conflictLines.updating },
  get GPU_BUSY() {
    return noRoomText();
  },
  /** A profile's value outside its model's range (`profiles.save` and `profiles.update`). */
  INVALID_INPUT: { range: w().web.features.compose.refusal.rangeOutside },
  UNSUPPORTED_BY_MODEL: w().web.features.compose.refusal.modelCannot,
});

/** The words of a failure by code (a failure the user can only repeat): the bell keeps them. */
const codeFailures = (): Readonly<Record<string, string>> => ({
  ENGINE_FAILED: w().web.features.compose.refusal.engineFailed,
});

/** The words {@link codeAnswers} has for the error, or undefined. */
function answerOf(error: unknown): string | undefined {
  const code = errorCode(error);
  const answers = codeAnswers();
  const row = code === null || !Object.hasOwn(answers, code) ? undefined : answers[code];
  if (typeof row === 'string' || row === undefined) {
    return row;
  }
  const reason = errorReason(error);
  return reason !== null && Object.hasOwn(row, reason) ? row[reason] : undefined;
}

/**
 * The toast of a refusal or a failure of credit and limits (the monthly limit, a missing key, the provider's own credit or key), from the
 * one table of words (`creditWords`): the limit and the key are answers to a press, the provider's refusals are failures; undefined for
 * any other error.
 */
function creditToast(error: unknown): ErrorToast | undefined {
  const state = creditStateOf(errorCode(error) ?? undefined, errorReason(error) ?? undefined);
  return state === undefined
    ? undefined
    : { text: creditWords(state).text, failed: state === 'balance' || state === 'auth' };
}

/**
 * What a toast says about a failed call and whether it is a failure: never the server's English line (that stays in the bell), but the
 * words of its `code` and `details.reason`, else `fallback`. A backend that did not answer says {@link BACKEND_LOST}; `LLM_UNAVAILABLE`
 * is {@link unavailableToast}; a refusal that only answers a press (PC-only, no room, the engine missing or installing, a model that
 * cannot) is not a failure. Everything else is, with `fallback` or the words of {@link codeFailures}.
 */
export function errorToast(error: unknown, fallback: string): ErrorToast {
  if (lostBackend(error)) {
    return { text: w().common.backendLost, failed: true };
  }
  if (errorCode(error) === 'LLM_UNAVAILABLE') {
    return unavailableToast(error);
  }
  if ((errorCode(error) ?? codeInMessage(error)) === 'FORBIDDEN') {
    return { text: w().common.pcOnly, failed: false };
  }
  const credit = creditToast(error);
  if (credit !== undefined) {
    return credit;
  }
  const answer = answerOf(error);
  if (answer !== undefined) {
    return { text: answer, failed: false };
  }
  const code = errorCode(error);
  const failures = codeFailures();
  const text = code !== null && Object.hasOwn(failures, code) ? failures[code] : undefined;
  return { text: text ?? fallback, failed: true };
}
