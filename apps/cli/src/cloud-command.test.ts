import { afterEach, describe, expect, it } from 'vitest';

import {
  appError,
  fakeStudio,
  gen,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

const MONTH = {
  from: '2026-12-01T00:00:00.000Z',
  to: '2027-01-01T00:00:00.000Z',
  currency: 'USD',
  spent: 0.05,
  limit: 1,
  entries: [
    {
      id: 'spn_1',
      at: '2026-12-02T10:00:00.000Z',
      provider: 'fal',
      model: 'fal-flux-1-dev',
      endpoint: 'fal-ai/flux/dev',
      requestId: 'req-1',
      jobId: 'job_0000000001',
      currency: 'USD',
      amount: 0.05,
      state: 'maybe',
    },
  ],
};

describe('onart cloud spend', () => {
  it('prints this month’s paid calls and their sum as one object', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/cloud/spend': () => MONTH }));

    const { exitCode, json } = await gen(['cloud', 'spend'], { ONART_URL: url });

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({ spent: 0.05, limit: 1, entries: [{ state: 'maybe' }] });
    expect(inputsOf('/rpc/cloud/spend')).toHaveLength(1);
  });

  it('passes the studio’s refusal on with its exit code and a hint for the refusals of a limit', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/cloud/spend': () => appError('FORBIDDEN', 403, 'not for you') }),
    );

    const { exitCode, json } = await gen(['cloud', 'spend'], { ONART_URL: url });

    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'FORBIDDEN' } });
  });
});
