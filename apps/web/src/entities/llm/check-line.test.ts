import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { checkLine, checkMark, checkText } from './check-line.ts';

describe('checkText', () => {
  it('counts the models, and names the one when the server has exactly one', () => {
    const { checkLine: words } = w().web.entities.llm;
    const { plural } = w().web.shared.lib;
    expect(checkText(checkLine({ ok: true, models: ['a', 'b', 'c'] }, false))).toBe(
      words.listed(plural.modelCount(3)),
    );
    expect(checkText(checkLine({ ok: true, models: ['solo'] }, false))).toBe(words.only('solo'));
    expect(checkText(checkLine({ ok: true, models: [] }, false))).toBe(
      words.listed(plural.modelCount(0)),
    );
  });

  it('states the fact of a failure and waits with «…» before the first answer', () => {
    expect(checkText(checkLine({ ok: false, error: 'refused' }, false))).toBe(
      w().web.entities.llm.checkLine.noConnection,
    );
    expect(checkText(checkLine(undefined, true))).toBe(w().common.backendSilent);
    expect(checkText(checkLine(undefined, false))).toBe('…');
  });
});

describe('checkMark', () => {
  it('is a check while connected, a warning when not or when the address is refused, the sync glyph before an answer', () => {
    const ok = checkLine({ ok: true, models: ['a'] }, false);
    const off = checkLine({ ok: false, error: 'refused' }, false);
    expect(checkMark(ok, false, false)).toEqual({ icon: 'check', tone: 'ok' });
    expect(checkMark(off, false, false)).toEqual({ icon: 'alert', tone: 'bad' });
    expect(checkMark(ok, false, true)).toEqual({ icon: 'alert', tone: 'bad' });
    expect(checkMark(ok, true, false).icon).toBe('connection-check');
    expect(checkMark(checkLine(undefined, false), false, false).tone).toBe('quiet');
  });
});
