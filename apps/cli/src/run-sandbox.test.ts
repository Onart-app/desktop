import { afterEach, describe, expect, it } from 'vitest';

import { SANDBOX_SLUG } from '@onart/contracts';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

/** A fake studio that lists `projects` and accepts a run. */
const studio = (projects: readonly unknown[]) =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => projects,
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
    }),
  );

describe('onart run with no --project', () => {
  it('works in the sandbox project', async () => {
    const sandbox = { ...PROJECT, id: 'prj_9876543210', slug: SANDBOX_SLUG };
    const url = await studio([PROJECT, sandbox]);

    const run = await gen(['run', '--prompt', 'a coin'], { ONART_URL: url });

    expect(run.exitCode).toBe(0);
    expect(inputsOf('/rpc/generate/submit')).toMatchObject([{ projectId: sandbox.id }]);
  });

  it('lists the known projects when the studio has no sandbox', async () => {
    const url = await studio([PROJECT]);

    const run = await gen(['run', '--prompt', 'a coin'], { ONART_URL: url });

    expect(run.exitCode).toBe(1);
    expect(run.json).toMatchObject({
      error: { code: 'NOT_FOUND', message: expect.stringContaining('known: demo') as unknown },
    });
    expect(inputsOf('/rpc/generate/submit')).toEqual([]);
  });
});
