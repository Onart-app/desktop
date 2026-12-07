import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

const STATUS_OF = (act: object) => ({
  running: '0.1.0',
  repo: 'owner/name',
  checking: false,
  checkedAt: '2026-12-06T10:00:00.000Z',
  available: null,
  problem: null,
  act,
});

describe('onart update', () => {
  it('reads the status by default, asks the repository with --check and presses «Оновити» with --apply, each one call', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/update/status': () => STATUS_OF({ state: 'idle' }),
        '/rpc/update/check': () => STATUS_OF({ state: 'idle' }),
        '/rpc/update/apply': () =>
          STATUS_OF({ state: 'waiting', holds: [{ kind: 'job', job: 'job_0123456789' }] }),
      }),
    );

    const read = await gen(['update'], { ONART_URL: url });
    await gen(['update', '--check'], { ONART_URL: url });
    const applied = await gen(['update', '--apply'], { ONART_URL: url });

    expect(read.exitCode).toBe(0);
    expect(read.stderr).toContain('no newer version; update idle');
    expect(applied.stderr).toContain('update waiting for job');
    expect([inputsOf('/rpc/update/status').length, inputsOf('/rpc/update/check').length]).toEqual([
      1, 1,
    ]);
    expect(inputsOf('/rpc/update/apply')).toHaveLength(1);
  });

  it('refuses two acts at once before any call', async () => {
    const url = await fakeStudio(studioRoutes({}));

    const { exitCode, json } = await gen(['update', '--apply', '--cancel'], { ONART_URL: url });

    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(inputsOf('/rpc/update/apply')).toEqual([]);
    expect(inputsOf('/rpc/update/cancel')).toEqual([]);
  });
});
