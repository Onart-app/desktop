import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { logRouteError } from './errors.ts';

import type { Logger } from 'pino';

const capture = () => {
  const calls: { level: string; obj: unknown }[] = [];
  const log = {
    warn: (obj: unknown) => calls.push({ level: 'warn', obj }),
    error: (obj: unknown) => calls.push({ level: 'error', obj }),
  } as unknown as Logger;
  return { calls, log };
};

describe('logRouteError', () => {
  it('logs an expected 4xx AppError at warn with its code', () => {
    const { calls, log } = capture();
    logRouteError(log, new AppError('NOT_FOUND', 'no such frame'));
    expect(calls).toEqual([{ level: 'warn', obj: { code: 'NOT_FOUND' } }]);
  });

  it('logs INTERNAL and unknown exceptions at error', () => {
    const { calls, log } = capture();
    logRouteError(log, new AppError('INTERNAL', 'boom'));
    logRouteError(log, new Error('boom'));
    expect(calls.map((c) => c.level)).toEqual(['error', 'error']);
  });
});
