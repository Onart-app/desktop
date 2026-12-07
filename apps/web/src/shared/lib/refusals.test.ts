import { describe, expect, it } from 'vitest';

import { w } from '../i18n/index.ts';
import { errorCode, errorReason, refusalLine, refusalLineToast, refusalToast } from './refusals.ts';

describe('errorCode and errorReason', () => {
  it('reads the code and the typed reason of an error, never its message', () => {
    const error = Object.assign(new Error('English'), {
      code: 'CONFLICT',
      data: { reason: 'low-disk' },
    });
    expect(errorCode(error)).toBe('CONFLICT');
    expect(errorReason(error)).toBe('low-disk');
    expect(errorCode(new Error('x'))).toBeNull();
    expect(errorCode(null)).toBeNull();
    expect(errorCode({ code: 5 })).toBeNull();
    expect(
      errorReason(Object.assign(new Error('x'), { code: 'CONFLICT', data: { reason: 'moving' } })),
    ).toBe('moving');
    expect(errorReason(Object.assign(new Error('x'), { data: { reason: 5 } }))).toBeNull();
    expect(errorReason('boom')).toBeNull();
  });
});

describe('refusalLine', () => {
  const words = {
    codes: { NOT_FOUND: 'No model' },
    reasons: { 'low-disk': 'Low disk' },
  };
  const conflict = (reason: string) => ({ code: 'CONFLICT', data: { reason } });

  it('reads the code first, then the typed reason of a CONFLICT', () => {
    expect(refusalLine({ code: 'NOT_FOUND' }, words)).toBe('No model');
    expect(refusalLine(conflict('low-disk'), words)).toBe('Low disk');
  });

  it('says the studio does not answer for any other code or reason, and never the message', () => {
    expect(refusalLine(conflict('weird'), words)).toBe(w().common.backendSilent);
    expect(refusalLine({ code: 'INTERNAL', data: { reason: 'low-disk' } }, words)).toBe(
      w().common.backendSilent,
    );
    expect(refusalLine(new Error('boom'), words)).toBe(w().common.backendSilent);
    expect(refusalLine(conflict('constructor'), words)).toBe(w().common.backendSilent);
  });
});

describe('refusalToast', () => {
  it('marks a failure unless the table words the refusal, which only answers the press', () => {
    expect(refusalToast('In use', 'Failed')).toEqual({
      text: 'In use',
      failed: false,
    });
    expect(refusalToast(null, 'Failed')).toEqual({ text: 'Failed', failed: true });
    expect(refusalToast(undefined, 'Failed').failed).toBe(true);
  });

  it('reads a catalog table the same way: its words answer, any other error fails', () => {
    const words = { codes: {}, reasons: { busy: 'Іде генерація' } };
    expect(refusalLineToast({ code: 'CONFLICT', data: { reason: 'busy' } }, words).failed).toBe(
      false,
    );
    expect(refusalLineToast({ code: 'CONFLICT', data: { reason: 'new' } }, words).failed).toBe(
      true,
    );
    expect(refusalLineToast(new Error('boom'), words).failed).toBe(true);
  });
});
