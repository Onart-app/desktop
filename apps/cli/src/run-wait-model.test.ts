import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { FRAME, job, PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

const RUN = ['run', '--project', 'demo', '--prompt', 'a coin'];

/** The routes `onart run --wait` needs; `jobs` answers each `jobs.list` poll in turn. */
const studio = (jobs: (call: number) => unknown, paused = false) =>
  fakeStudio(
    studioRoutes({
      '/rpc/queue/status': () => ({ paused, running: null, queued: 1, waitingGpu: 0 }),
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
      '/rpc/jobs/list': (_input, call) => jobs(call),
      '/rpc/frames/get': () => FRAME,
    }),
  );

describe('onart run --wait for a model that waits', () => {
  it('ends a --wait whose job waits for a model nothing will load, on the second poll: exit 7 with the parts, the load and the cancel commands, the job left waiting', async () => {
    const key = 'diffusion:0123456789abcdef';
    const stuck = await studio(() => [
      job({
        state: 'waiting_model',
        waitingFor: { kind: 'model', keys: [key], auto: false, loading: false },
      }),
    ]);
    const { exitCode, json } = await gen([...RUN, '--wait'], { ONART_URL: stuck });

    expect(exitCode).toBe(7);
    expect(json).toMatchObject({
      error: {
        code: 'MODEL_NOT_LOADED',
        details: {
          keys: [key],
          hint: expect.stringContaining('onart load') as unknown,
          cancel: 'onart cancel job_0123456789',
          jobs: [{ id: 'job_0123456789', state: 'waiting_model' }],
        },
      },
    });
    expect(inputsOf('/rpc/jobs/list')).toHaveLength(2);
    expect(inputsOf('/rpc/jobs/cancel')).toEqual([]); // the job stays: a later load runs it
  });

  it('ends exit 5 `paused`, not 7, while the queue is paused: the pause holds the job, and it stays queued', async () => {
    const stuck = await studio(
      () => [
        job({
          state: 'waiting_model',
          waitingFor: { kind: 'model', keys: [], auto: false, loading: false },
        }),
      ],
      true,
    );
    const { exitCode, json } = await gen([...RUN, '--wait'], { ONART_URL: stuck });

    expect(exitCode).toBe(5);
    expect(json).toMatchObject({ error: { code: 'CANCELLED', details: { reason: 'paused' } } });
    expect(inputsOf('/rpc/jobs/cancel')).toEqual([]);
  });

  it('keeps waiting while a load is coming (automatic, or one under way)', async () => {
    const coming = await studio((call) => [
      job({
        state: call < 4 ? 'waiting_model' : 'done',
        waitingFor: { kind: 'model', keys: [], auto: call % 2 === 1, loading: call % 2 === 0 },
      }),
    ]);
    const { exitCode } = await gen([...RUN, '--wait'], { ONART_URL: coming });

    expect(exitCode).toBe(0);
  });
});
