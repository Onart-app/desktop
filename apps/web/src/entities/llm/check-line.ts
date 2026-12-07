import { w } from '../../shared/i18n/index.ts';
import { modelCount } from '../../shared/lib/index.ts';

import type { LlmKnob, LlmTestResult } from '@onart/contracts';

/**
 * What the check line says: the server answered with `models` ids (`only` names the one when it is one; `knobs` are the sampling knobs it reported for the chosen model
 * and `priced` whether it reports what a call costs), or `off` with the fact, or nothing yet.
 */
export type CheckLine =
  | { kind: 'none' }
  | { kind: 'ok'; models: number; only?: string; knobs?: readonly LlmKnob[]; priced?: boolean }
  | { kind: 'off'; text: string };

/** The line shown when the call itself failed: the studio, not the LLM server, did not answer. */
const studioDown = (): string => w().common.backendSilent;

/** Reads the result of `settings.testLlm` (or the failure of the call) as the line under the address. */
export function checkLine(result: LlmTestResult | undefined, failed: boolean): CheckLine {
  if (failed) {
    return { kind: 'off', text: studioDown() };
  }
  if (result === undefined) {
    return { kind: 'none' };
  }
  if (result.ok) {
    const [only, ...rest] = result.models ?? [];
    return {
      kind: 'ok',
      models: result.models?.length ?? 0,
      ...(only !== undefined && rest.length === 0 ? { only } : {}),
      knobs: result.knobs ?? [],
      priced: result.priced === true,
    };
  }
  // the server's own words (`result.error`) are English: the line states the fact only
  return { kind: 'off', text: w().web.entities.llm.checkLine.noConnection };
}

/** The words of a check: «Зʼєднано, 3 моделі», «Зʼєднано: solo» (the one model it has, which the helper takes by itself), «Немає зʼєднання», «Бекенд не відповідає», and «…» before the first answer. */
export function checkText(line: CheckLine): string {
  if (line.kind === 'ok') {
    if (line.only !== undefined) {
      return w().web.entities.llm.checkLine.only(line.only);
    }
    return w().web.entities.llm.checkLine.listed(modelCount(line.models));
  }
  return line.kind === 'off' ? line.text : '…';
}

/** The mark a field wears for a check: the icon and its signal (`ok` green, `bad` red, `quiet` while nothing is known yet). */
export interface CheckMark {
  readonly icon: 'check' | 'alert' | 'connection-check';
  readonly tone: 'ok' | 'bad' | 'quiet';
}

/** The mark of the connection state that lives in the address field: a check while connected, a warning while it is not (or the address is refused), the sync glyph while a check runs or has not answered yet. */
export function checkMark(line: CheckLine, checking: boolean, refused: boolean): CheckMark {
  if (refused) {
    return { icon: 'alert', tone: 'bad' };
  }
  if (checking || line.kind === 'none') {
    return { icon: 'connection-check', tone: 'quiet' };
  }
  return line.kind === 'ok' ? { icon: 'check', tone: 'ok' } : { icon: 'alert', tone: 'bad' };
}
