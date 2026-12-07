// How the SPA reads a failed call: its code and its typed `details` (never its English message), and the one-liner of a refusal.

import { w } from '../i18n/index.ts';
import { EngineFlagsFailedDetailsSchema } from '@onart/contracts';

/** The code of a failed call (`CONFLICT`, `NOT_FOUND`, …), or null for any other failure. */
export const errorCode = (error: unknown): string | null =>
  typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : null;

/** The HTTP status of a failed call that carries one (`401`, `404`), or null: the answer of a layer in front of the studio's own codes. */
export const errorStatus = (error: unknown): number | null =>
  typeof error === 'object' &&
  error !== null &&
  'status' in error &&
  typeof error.status === 'number'
    ? error.status
    : null;

/** The typed `data` of a failed call (the studio's `details`), or null when the error carries none: what the reason and the schema readers start from. */
export function refusalData(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'data' in error ? error.data : null;
}

/** The typed `details.reason` of a failed call (the studio's `data.reason`), or null; never its English message. */
export function errorReason(error: unknown): string | null {
  const data = refusalData(error);
  return typeof data === 'object' &&
    data !== null &&
    'reason' in data &&
    typeof data.reason === 'string'
    ? data.reason
    : null;
}

/**
 * Whether a door that needs the engine refused for want of it (`ENGINE_UNAVAILABLE`, except while an install has it out of use): the
 * window says it with `toastEngineMissing` and its way out.
 */
export const isEngineMissingError = (error: unknown): boolean =>
  errorCode(error) === 'ENGINE_UNAVAILABLE' &&
  errorReason(error) !== 'engine-installing' &&
  engineFlagsFailure(refusalData(error)) === null;

/** What a start that failed with the user's extra flags is called, naming them; null for any other failure. Read from `details`, never the English line. */
export function engineFlagsFailure(details: unknown): string | null {
  const parsed = EngineFlagsFailedDetailsSchema.safeParse(details);
  return parsed.success
    ? w().web.shared.lib.refusals.engineFlags(parsed.data.flags.join(' '))
    : null;
}

/** What a catalog's refused download is told by: its `code`-keyed one-liners (checked first) and the `CONFLICT` reasons' lines. */
export interface RefusalWords {
  /** A line for a whole code: `NOT_FOUND` → «LoRA не знайдено». */
  codes: Readonly<Record<string, string>>;
  /** A line for a `CONFLICT`'s typed reason slug: `low-disk` → «Не вистачає місця». */
  reasons: Readonly<Record<string, string>>;
}

const notAnswering = (): string => w().common.backendSilent;

/** The line `words` has for the error's code or its typed `details.reason` (never its English message), or null when the table words neither. */
function wordedRefusal(error: unknown, words: RefusalWords): string | null {
  const code = errorCode(error);
  if (code !== null && Object.hasOwn(words.codes, code)) {
    return words.codes[code] ?? null;
  }
  const reason = errorReason(error);
  return code === 'CONFLICT' && reason !== null && Object.hasOwn(words.reasons, reason)
    ? (words.reasons[reason] ?? null)
    : null;
}

/**
 * The one fact line for a refused download, read from the error's code and its typed `details.reason`, never from its English message;
 * «Бекенд не відповідає» for anything the catalog has no words for.
 */
export function refusalLine(error: unknown, words: RefusalWords): string {
  return wordedRefusal(error, words) ?? notAnswering();
}

/** {@link refusalLine} as a toast: a refusal the table words only answers the press; the line for anything else is a failure ({@link refusalToast}). */
export function refusalLineToast(
  error: unknown,
  words: RefusalWords,
): { text: string; failed: boolean } {
  return refusalToast(wordedRefusal(error, words), notAnswering());
}

/**
 * The words and the mark of a toast about a call the studio refused: `words` is what the site's table has for the error's code or
 * reason (a line to act on), `fallback` the plain line for any other failure. A refusal the table words only answers a press, so it
 * carries no error mark; a failure the table does not word is marked, and the bell keeps it. Spread it into `showToast`.
 */
export function refusalToast(
  words: string | null | undefined,
  fallback: string,
): { text: string; failed: boolean } {
  return words === null || words === undefined
    ? { text: fallback, failed: true }
    : { text: words, failed: false };
}

/**
 * The source's own words of a download it refused for this account (`details.message` of the `denied` refusal: Hugging Face's «Access to model … is restricted»), or null
 * when the refusal carries none. They are the source's text, not the studio's English line, and the page shows them as they came.
 */
export function sourceWords(error: unknown): string | null {
  const data = refusalData(error);
  return errorReason(error) === 'denied' &&
    typeof data === 'object' &&
    data !== null &&
    'message' in data &&
    typeof data.message === 'string' &&
    data.message !== ''
    ? data.message
    : null;
}
