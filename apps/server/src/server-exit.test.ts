import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { SERVER_EXIT_CODES, serverExitCodeFor } from './server-exit.ts';

describe('serverExitCodeFor', () => {
  it('gives a database written by a newer version its own code', () => {
    const newer = new AppError('CONFLICT', 'newer', {
      details: { migration: '099-x', reason: 'database-newer' },
    });
    expect(serverExitCodeFor(newer)).toBe(SERVER_EXIT_CODES.databaseNewer);
  });

  it('gives a first start after an update that could not migrate its own code', () => {
    const failed = new AppError('CONFLICT', 'failed', { details: { reason: 'migration-failed' } });
    expect(serverExitCodeFor(failed)).toBe(SERVER_EXIT_CODES.migrationFailed);
  });

  it('keeps 1 for every other failure, also a CONFLICT of another kind', () => {
    expect(serverExitCodeFor(new AppError('CONFLICT', 'port busy'))).toBe(1);
    expect(
      serverExitCodeFor(new AppError('CONFLICT', 'bad', { details: { migration: '2' } })),
    ).toBe(1);
    expect(serverExitCodeFor(new Error('boom'))).toBe(1);
    expect(serverExitCodeFor('text')).toBe(1);
  });
});
