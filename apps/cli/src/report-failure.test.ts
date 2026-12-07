import { afterEach, describe, expect, it } from 'vitest';

import {
  appError,
  fakeStudio,
  gen,
  genQuick,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { job, PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

const RUN = ['run', '--project', 'demo', '--prompt', 'a coin', '--wait'];

/** The routes `onart run --wait` needs, and `agent.report` as the studio answers it. */
const studio = (extra: Record<string, () => unknown> = {}, jobs: () => unknown = () => []) =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
      '/rpc/jobs/list': jobs,
      '/rpc/agent/report': () => ({ recorded: true }),
      ...extra,
    }),
  );

describe('a command that failed on the CLI side tells the call log', () => {
  it('reports the code of a job that failed while --wait watched it, once, as the same call', async () => {
    const failed = job({
      state: 'failed',
      frameId: undefined,
      error: { code: 'ENGINE_FAILED', message: 'out of memory', details: { kind: 'oom' } },
    });
    const url = await studio({}, () => [failed]);

    const { exitCode } = await gen(RUN, { ONART_URL: url });

    expect(exitCode).toBe(2);
    expect(inputsOf('/rpc/agent/report')).toEqual([{ outcome: 'ENGINE_FAILED' }]);
    const reportRequest = seen.find((request) => request.url === '/rpc/agent/report');
    const submitRequest = seen.find((request) => request.url === '/rpc/generate/submit');
    expect(reportRequest?.headers['x-onart-call']).toBeDefined();
    expect(reportRequest?.headers['x-onart-call']).toBe(submitRequest?.headers['x-onart-call']);
  });

  it('reports a cancelled job too, and nothing for a command that succeeded', async () => {
    const url = await studio({}, () => [job({ state: 'cancelled', frameId: undefined })]);
    expect((await gen(RUN, { ONART_URL: url })).exitCode).toBe(5);
    expect(inputsOf('/rpc/agent/report')).toEqual([{ outcome: 'CANCELLED' }]);

    await stopFakeStudio();
    const ok = await studio({}, () => [job()]);
    expect((await gen(['project', 'list'], { ONART_URL: ok })).exitCode).toBe(0);
    expect(inputsOf('/rpc/agent/report')).toEqual([]);
  });

  it('stays quiet about a failure the studio itself answered with: its log has it already', async () => {
    const url = await studio({
      '/rpc/generate/submit': () => appError('GPU_BUSY', 503, 'the GPU is held'),
    });

    const { exitCode, json } = await gen(RUN, { ONART_URL: url });

    expect(exitCode).toBe(2);
    expect(json).toMatchObject({ error: { code: 'GPU_BUSY' } });
    expect(inputsOf('/rpc/agent/report')).toEqual([]);
  });

  it('reports a wait that timed out under its own word, as the same call', async () => {
    const url = await studio({}, () => [job({ state: 'running', frameId: undefined })]);
    const { exitCode, json } = await genQuick([...RUN, '--wait-timeout', '1'], { ONART_URL: url });
    expect(exitCode).toBe(3);
    expect(json).toMatchObject({ error: { code: 'WAIT_TIMED_OUT' } });
    expect(inputsOf('/rpc/agent/report')).toEqual([{ outcome: 'WAIT_TIMED_OUT' }]);
  });

  it('does not report a studio that did not answer: there is no code the log knows', async () => {
    const { exitCode, json } = await gen(RUN, { ONART_URL: 'http://127.0.0.1:1' });
    expect(exitCode).toBe(4);
    expect(json).toMatchObject({ error: { code: 'STUDIO_UNREACHABLE' } });
    expect(inputsOf('/rpc/agent/report')).toEqual([]);
  });

  it('sends nothing for a command that failed before it asked the studio anything', async () => {
    const url = await studio();
    const { exitCode } = await gen(['pp', '4096', 'frm_0123456789'], { ONART_URL: url });
    expect(exitCode).toBe(1);
    expect(seen).toHaveLength(0);
  });

  it('never fails the command: a studio that cannot take the report leaves the exit code alone', async () => {
    const failed = job({
      state: 'failed',
      frameId: undefined,
      error: { code: 'ENGINE_FAILED', message: 'out of memory' },
    });
    const url = await studio(
      { '/rpc/agent/report': () => appError('INTERNAL', 500, 'the log is broken') },
      () => [failed],
    );
    const { exitCode, json } = await gen(RUN, { ONART_URL: url });
    expect(exitCode).toBe(2);
    expect(json).toMatchObject({ error: { code: 'ENGINE_FAILED' } });
    expect(inputsOf('/rpc/agent/report')).toHaveLength(1);
  });
});
