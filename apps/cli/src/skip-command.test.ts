import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

describe('onart skip', () => {
  it('asks the studio to skip the job and prints the steps the frame is finished from', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/jobs/skip': () => ({ stepsDone: 12, stepsTotal: 25 }) }),
    );
    const done = await gen(['skip', 'job_0123456789'], { ONART_URL: url });
    expect(done.json).toEqual({ stepsDone: 12, stepsTotal: 25 });
    expect(inputsOf('/rpc/jobs/skip')).toEqual([{ id: 'job_0123456789' }]);
  });

  it('exits 1 for an id that is not a job, before any call', async () => {
    const url = await fakeStudio(studioRoutes({}));
    expect((await gen(['skip', 'trn_0123456789'], { ONART_URL: url })).exitCode).toBe(1);
    expect(inputsOf('/rpc/jobs/skip')).toEqual([]);
  });
});
