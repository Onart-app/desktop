import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { PROJECT, THREAD } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

describe('onart run on a studio the user put on maintenance', () => {
  it("answers exit 8 with the user's message in one JSON object, and polls nothing", async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/threads/ensure': () => THREAD,
        '/rpc/generate/submit': () => ({
          status: 503,
          json: {
            defined: true,
            code: 'MAINTENANCE',
            status: 503,
            message: 'Onart is on maintenance',
            data: { message: 'Back at 18:00' },
          },
        }),
      }),
    );
    const { exitCode, json } = await gen(
      ['run', '--project', 'demo', '--prompt', 'a coin', '--wait'],
      { ONART_URL: url },
    );
    expect(exitCode).toBe(8);
    expect(json).toMatchObject({
      error: { code: 'MAINTENANCE', details: { message: 'Back at 18:00' } },
    });
    expect(inputsOf('/rpc/jobs/list')).toEqual([]);
  });
});
