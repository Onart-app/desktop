import { afterEach, describe, expect, it } from 'vitest';

import {
  REFUSING_URL,
  appError,
  fakeStudio,
  gen,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { FRAME, job, PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

import type { Handler } from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

const RUN = ['run', '--project', 'demo', '--prompt', 'a coin'];

/** A studio that is busy or goes away: the submit and the `--wait` polls must not lose the turn. */
describe('a busy or failing studio during run', () => {
  const routes = (submit: Handler | undefined, jobs: (call: number) => unknown): Handler => {
    const normal = studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
      '/rpc/jobs/list': (_input, call) => jobs(call),
      '/rpc/frames/get': () => FRAME,
    });
    return (request, response) => {
      if (request.url === '/rpc/generate/submit' && submit !== undefined) {
        submit(request, response);
        return;
      }
      normal(request, response);
    };
  };
  const done = () => [job()];

  it('keeps the studio refusal of a frame past the model’s pixel count: exit 1 with the largest area named', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/threads/ensure': () => THREAD,
        '/rpc/generate/submit': () =>
          appError('UNSUPPORTED_BY_MODEL', 422, 'The frame must hold at most 4300800 px'),
      }),
    );
    const { exitCode, json } = await gen([...RUN, '--width', '2752', '--height', '2752'], {
      ONART_URL: url,
    });
    expect(exitCode).toBe(1);
    expect(json).toMatchObject({
      error: {
        code: 'UNSUPPORTED_BY_MODEL',
        message: expect.stringContaining('4300800') as unknown,
      },
    });
  });

  it('sends the run under the conventional mode name when the studio cannot answer models.list', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/threads/ensure': () => THREAD,
        '/rpc/generate/submit': () => SUBMITTED,
        '/rpc/models/list': () => appError('INTERNAL', 500, 'no list'),
      }),
    );
    const { exitCode } = await gen(RUN, { ONART_URL: url });
    expect(exitCode).toBe(0);
    expect(inputsOf('/rpc/generate/submit')[0]).toMatchObject({ mode: 't2i' });
  });

  // Also the proof that `run` submits through `askChange`: only a change call words a lost answer as «may be queued»
  // (a plain `ask` says STUDIO_UNREACHABLE); the bound that call gets is checked in studio-call.test.ts.
  it('calls a submit that lost its answer NO_ANSWER, exit 6, not "unreachable": it may be queued', async () => {
    const url = await fakeStudio(
      routes((request) => {
        request.socket.destroy();
      }, done),
    );
    const { exitCode, json } = await gen(RUN, { ONART_URL: url });
    expect(exitCode).toBe(6);
    expect(json).toMatchObject({
      error: {
        code: 'NO_ANSWER',
        message: expect.stringMatching(/may still have been queued/) as unknown,
      },
    });
    expect(JSON.stringify(json)).not.toMatch(/onart up|mayBeQueued|STUDIO_UNREACHABLE/);
  });

  it('keeps the plain "unreachable" answer when nothing was sent (connection refused)', async () => {
    const { exitCode, json } = await gen(RUN, { ONART_URL: REFUSING_URL });
    expect(exitCode).toBe(4);
    expect(JSON.stringify(json)).toMatch(/onart up/);
    expect(JSON.stringify(json)).not.toMatch(/mayBeQueued|NO_ANSWER/);
  });

  it('survives failed polls during --wait', async () => {
    const normal = routes(undefined, done);
    let polls = 0;
    const url = await fakeStudio((request, response) => {
      polls += request.url === '/rpc/jobs/list' ? 1 : 0;
      if (request.url === '/rpc/jobs/list' && polls <= 2) {
        request.socket.destroy();
        return;
      }
      normal(request, response);
    });
    const { exitCode, json } = await gen([...RUN, '--wait'], { ONART_URL: url });
    expect(exitCode).toBe(0);
    expect(polls).toBeGreaterThanOrEqual(3);
    expect(json).toMatchObject({ turnId: SUBMITTED.turnId, frames: [{ id: 'frm_0123456789' }] });
  });

  it('prints the turnId when the studio stays away during --wait, so onart wait can resume', async () => {
    const normal = routes(undefined, done);
    const url = await fakeStudio((request, response) => {
      if (request.url === '/rpc/jobs/list') {
        request.socket.destroy();
        return;
      }
      normal(request, response);
    });
    const { exitCode, json } = await gen([...RUN, '--wait'], { ONART_URL: url });
    expect(exitCode).toBe(4);
    expect(json).toMatchObject({
      error: {
        code: 'STUDIO_UNREACHABLE',
        details: { turnId: SUBMITTED.turnId, projectId: PROJECT.id, threadId: THREAD.id },
      },
    });
  });
});
