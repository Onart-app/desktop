import { describe, expect, it } from 'vitest';

import { refusalLine, waitLine } from './guard-words.ts';
import { w } from '../../shared/i18n/index.ts';

describe('the guard page words', () => {
  it('says the wait plainly, in seconds and then minutes', () => {
    const wait = w().web.pages.pGuard.wait;
    expect(waitLine(20)).toBe(wait('20s'));
    expect(waitLine(60)).toBe(wait('1m'));
    expect(waitLine(125)).toBe(wait('2m 5s'));
  });

  it('has one line for each refusal', () => {
    expect(refusalLine({ ok: false, reason: 'wrong-password' }, 0)).toBe(
      w().web.pages.pGuard.wrong,
    );
    expect(refusalLine({ ok: false, reason: 'unreachable' }, 0)).toBe(w().common.backendSilent);
    expect(refusalLine({ ok: false, reason: 'wait', retryAfterSec: 10 }, 7)).toBe(waitLine(7));
  });
});
