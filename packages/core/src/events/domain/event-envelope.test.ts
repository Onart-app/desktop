import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { parseLastEventId, toEnvelope } from './event-envelope.ts';

describe('parseLastEventId', () => {
  it('reads nothing as live-only and digits as the id to resume after', () => {
    expect(parseLastEventId(undefined)).toBeUndefined();
    expect(parseLastEventId('')).toBeUndefined();
    expect(parseLastEventId(' 0 ')).toBe(0);
    expect(parseLastEventId('42')).toBe(42);
  });

  it.each(['-1', '1.5', 'abc', '1e3', '9999999999999999'])('refuses %s', (raw) => {
    expect(() => parseLastEventId(raw)).toThrow(AppError);
    expect(() => parseLastEventId(raw)).toThrow(/Last-Event-ID/);
  });
});

describe('toEnvelope', () => {
  it('puts id and time around the draft', () => {
    const data = { kind: 'comfy', state: 'ready', model: null } as const;
    expect(toEnvelope(7, '2026-10-16T12:00:00.000Z', { type: 'engine.status', data })).toEqual({
      id: 7,
      type: 'engine.status',
      at: '2026-10-16T12:00:00.000Z',
      data,
    });
  });
});
