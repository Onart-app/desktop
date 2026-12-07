import { describe, expect, it } from 'vitest';

import { engineRefusal, errorToast, helperReason, unavailableToast } from './error-text.ts';

const coded = (code: string, data?: unknown): Error =>
  Object.assign(new Error('The server`s English line'), {
    code,
    ...(data === undefined ? {} : { data }),
  });

describe('errorToast', () => {
  it('never shows the server`s English line: any failure says the fallback, marked', () => {
    const contract = coded('INVALID_INPUT', { issues: [{ path: 'instruction', message: 'x' }] });
    for (const error of [contract, coded('INVALID_INPUT'), new Error('boom'), 'text', null]) {
      expect(errorToast(error, 'Failed')).toEqual({ text: 'Failed', failed: true });
    }
    // not JSON after all: still not shown
    expect(errorToast(new Error('{not json'), 'f')).toEqual({ text: 'f', failed: true });
  });

  it('does not mark a refusal that only answers a press: PC-only (also as a JSON body), no room, the engine out', () => {
    const body = JSON.stringify({
      code: 'FORBIDDEN',
      message: 'settings.set works only on the PC',
    });
    expect(errorToast(new Error(body), 'f').failed).toBe(false);
    expect(errorToast(coded('FORBIDDEN'), 'f').failed).toBe(false);
    expect(errorToast(coded('GPU_BUSY', { reason: 'no-room' }), 'f').failed).toBe(false);
    for (const reason of ['engine-missing', 'engine-installing']) {
      expect(errorToast(coded('ENGINE_UNAVAILABLE', { reason }), 'f').failed).toBe(false);
    }
  });

  it('marks what no row words: a reason it does not know, a broken engine, a body of another code', () => {
    expect(errorToast(coded('ENGINE_UNAVAILABLE', { reason: 'something-new' }), 'f')).toEqual({
      text: 'f',
      failed: true,
    });
    expect(errorToast(coded('ENGINE_FAILED'), 'f').failed).toBe(true);
    const other = JSON.stringify({ code: 'INTERNAL', message: 'boom' });
    expect(errorToast(new Error(other), 'f')).toEqual({ text: 'f', failed: true });
  });
});

describe('an unavailable helper', () => {
  it('marks only what the user cannot answer with a press: no model and not loaded are answers', () => {
    const marks = (data?: unknown): boolean =>
      unavailableToast(coded('LLM_UNAVAILABLE', data)).failed;
    expect(marks({ reason: 'no-model' })).toBe(false);
    expect(marks({ reason: 'not-loaded' })).toBe(false);
    expect(marks({ reason: 'failed' })).toBe(true);
    expect(marks({ reason: 'no-engine' })).toBe(true);
    // another server, an unknown reason: the helper does not answer, the line is shared
    expect(marks()).toBe(true);
    expect(marks({ reason: 'something-new' })).toBe(true);
    expect(errorToast(coded('LLM_UNAVAILABLE', { reason: 'no-model' }), 'f').failed).toBe(false);
  });

  it('reads the reason only from a helper error`s typed details', () => {
    expect(helperReason(coded('LLM_UNAVAILABLE', { reason: 'failed' }))).toBe('failed');
    expect(helperReason(coded('LLM_UNAVAILABLE', { kind: 'unreachable' }))).toBeNull();
    expect(helperReason(coded('CONFLICT', { reason: 'failed' }))).toBeNull();
    expect(helperReason('boom')).toBeNull();
  });
});

describe('engineRefusal', () => {
  it('reads the reason a door refused at once for the engine, from the typed details', () => {
    expect(engineRefusal(coded('ENGINE_UNAVAILABLE', { reason: 'engine-missing' }))).toBe(
      'engine-missing',
    );
    expect(engineRefusal(coded('ENGINE_UNAVAILABLE', { reason: 'engine-installing' }))).toBe(
      'engine-installing',
    );
  });
});
