import { LLM_START_FAILURES } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { HUB_DOWNLOAD_REFUSALS } from '../../shared/lib/index.ts';

import { refusalOf, startFailureWord } from './failures.ts';

const refused = (code: string, reason?: string): Error =>
  Object.assign(new Error('English'), {
    code,
    ...(reason === undefined ? {} : { data: { reason } }),
  });

describe('startFailureWord', () => {
  it('has its own line for every reason the studio can give, and the generic one without a reason', () => {
    const words = LLM_START_FAILURES.map((reason) => startFailureWord(reason));
    expect(new Set(words).size).toBe(LLM_START_FAILURES.length);
    expect(words).toEqual(
      LLM_START_FAILURES.map((reason) => w().web.entities.llm.startFailures[reason]),
    );
    expect(startFailureWord(undefined)).toBe(startFailureWord('other'));
  });
});

describe('refusalOf', () => {
  it('reads the CONFLICT reason, from the shared hub table or its own', () => {
    expect(refusalOf(refused('CONFLICT', 'low-disk'))).toBe(HUB_DOWNLOAD_REFUSALS['low-disk']);
    const own = refusalOf(refused('CONFLICT', 'split'));
    expect(own).not.toBe(refusalOf(new Error('boom')));
    expect(Object.values(HUB_DOWNLOAD_REFUSALS)).not.toContain(own);
  });

  it('never shows English: an unknown reason, another code or a plain error is one fallback line', () => {
    const fallback = refusalOf(new Error('boom'));
    expect(refusalOf(refused('CONFLICT', 'something-new'))).toBe(fallback);
    expect(refusalOf(refused('INTERNAL', 'low-disk'))).toBe(fallback);
    expect(refusalOf(refused('NOT_FOUND'))).not.toBe(fallback);
  });
});
