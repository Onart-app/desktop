import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

const ANSWER = { turnId: 'trn_0123456789', jobIds: ['job_0123456789'], cached: [], warnings: [] };

describe('onart more', () => {
  it('sends generate.more with a count (one by default) or with the seeds', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/generate/more': () => ANSWER }));
    const counted = await gen(['more', 'trn_0123456789', '2'], { ONART_URL: url });
    expect(counted.json).toEqual(ANSWER);
    await gen(['more', 'trn_0123456789'], { ONART_URL: url });
    await gen(['more', 'trn_0123456789', '--seeds', '4,5'], { ONART_URL: url });
    expect(inputsOf('/rpc/generate/more')).toEqual([
      { turnId: 'trn_0123456789', count: 2 },
      { turnId: 'trn_0123456789', count: 1 },
      { turnId: 'trn_0123456789', seeds: [4, 5] },
    ]);
  });

  it('exits 1 before any call for a bad turn, count or seed list, or both a count and seeds', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/generate/more': () => ANSWER }));
    for (const args of [
      ['more', 'job_0123456789'],
      ['more', 'trn_0123456789', '0'],
      ['more', 'trn_0123456789', 'x'],
      ['more', 'trn_0123456789', '--seeds', '1,,2'],
      ['more', 'trn_0123456789', '3', '--seeds', '1'],
    ]) {
      expect((await gen(args, { ONART_URL: url })).exitCode).toBe(1);
    }
    expect(inputsOf('/rpc/generate/more')).toEqual([]);
  });
});
