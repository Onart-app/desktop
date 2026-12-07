import { errorCode } from '../../shared/lib/index.ts';

/** How the studio refused a `settings.set`: it judged the value (`invalid`), or the call failed some other way. */
export type Refusal = 'invalid' | 'failed';

/**
 * Reads a refused `settings.set` as a kind, never as text: the studio's own words are English and
 * instructional, the section shows a short Ukrainian fact of its own for each kind.
 */
export function settingsRefusalOf(error: unknown): Refusal {
  return errorCode(error) === 'INVALID_INPUT' ? 'invalid' : 'failed';
}
