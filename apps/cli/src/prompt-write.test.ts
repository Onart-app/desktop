import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { FRAME } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

const BASE = 'frm_0123456789';
const STYLE = 'ast_0123456789';
const MASK = 'ast_0000000042';

describe('onart prompt write --image', () => {
  it('sends the pictures with the brief, each with its role in the order given, a bare id being a reference', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/prompt/correct': () => ({ positive: 'A woman in a pink dress.' }) }),
    );

    const written = await gen(
      ['prompt', 'write', 'she is in a pink dress', '--image', `base=${BASE}`, '--image', STYLE],
      { ONART_URL: url },
    );

    expect(written.exitCode).toBe(0);
    expect(inputsOf('/rpc/prompt/correct')).toEqual([
      {
        positive: '',
        instruction: 'she is in a pink dress',
        pictures: [
          { role: 'base', image: BASE },
          { role: 'reference', image: STYLE },
        ],
      },
    ]);
  });

  it('sends the base with its painted area (--area), so the helper writes by the «Ділянка» text and sees the contour', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/prompt/correct': () => ({ positive: 'Add a tea set.' }) }),
    );

    const written = await gen(
      [
        'prompt',
        'write',
        'add a tea set',
        '--image',
        `base=${BASE}`,
        '--image',
        STYLE,
        '--area',
        MASK,
      ],
      { ONART_URL: url },
    );

    expect(written.exitCode).toBe(0);
    expect(inputsOf('/rpc/prompt/correct')).toEqual([
      {
        positive: '',
        instruction: 'add a tea set',
        pictures: [
          { role: 'base', image: BASE, area: MASK },
          { role: 'reference', image: STYLE },
        ],
      },
    ]);
  });

  it('refuses an area with no base picture, and a frame given as the mask, before anything is asked of the studio', async () => {
    const url = await fakeStudio(studioRoutes({}));

    const noBase = await gen(['prompt', 'write', 'a fox', '--image', STYLE, '--area', MASK], {
      ONART_URL: url,
    });
    const frame = await gen(
      ['prompt', 'write', 'a fox', '--image', `base=${BASE}`, '--area', BASE],
      {
        ONART_URL: url,
      },
    );

    expect([noBase.exitCode, frame.exitCode]).toEqual([1, 1]);
    expect(inputsOf('/rpc/prompt/correct')).toEqual([]);
  });

  it('refuses a picture given as a file without a project, before anything is asked of the studio', async () => {
    const url = await fakeStudio(studioRoutes({}));

    const refused = await gen(['prompt', 'write', 'a fox', '--image', 'style=pose.png'], {
      ONART_URL: url,
    });

    expect(refused.exitCode).toBe(1);
    expect(inputsOf('/rpc/prompt/correct')).toEqual([]);
  });
});

describe('onart prompt detail', () => {
  it('sends the frame, its mask and the brief with the frame’s project, and answers the helper’s entries; no mask is refused before any call', async () => {
    const area = { bounds: { x: 1, y: 2, width: 300, height: 200 }, positive: 'a red car' };
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/frames/get': () => FRAME,
        '/rpc/prompt/detail': () => ({ areas: [area] }),
      }),
    );

    const written = await gen(['prompt', 'detail', BASE, '--mask', MASK, '--brief', 'the cars'], {
      ONART_URL: url,
    });
    const refused = await gen(['prompt', 'detail', BASE], { ONART_URL: url });

    expect(written.json).toEqual({ areas: [area] });
    expect(refused.exitCode).toBe(1);
    expect(inputsOf('/rpc/prompt/detail')).toEqual([
      { frameId: BASE, mask: MASK, projectId: FRAME.projectId, instruction: 'the cars' },
    ]);
  });
});

describe('onart prompt write while the queue is paused', () => {
  const lost = (paused: boolean) => {
    const queue = studioRoutes({
      '/rpc/queue/status': () => ({ paused, running: null, queued: 0, waitingGpu: 0 }),
    });
    return fakeStudio((request, response) => {
      if (request.url === '/rpc/prompt/correct') {
        request.socket.destroy(); // the call waits on for the paused queue and the answer never comes
        return;
      }
      queue(request, response);
    });
  };

  it('ends exit 5 `paused` when the call got no answer and the queue is paused: nothing is lost, run it again after the resume', async () => {
    const run = await gen(['prompt', 'write', 'a fox'], { ONART_URL: await lost(true) });

    expect(run.exitCode).toBe(5);
    expect(run.json).toMatchObject({ error: { code: 'CANCELLED', details: { reason: 'paused' } } });
  });

  it('ends exit 3 saying nothing was queued when the queue is not paused: a dropped helper call may be run again', async () => {
    const run = await gen(['prompt', 'write', 'a fox'], { ONART_URL: await lost(false) });

    expect(run.exitCode).toBe(3);
    expect(run.json).toMatchObject({
      error: {
        code: 'WAIT_TIMED_OUT',
        message: expect.stringContaining('nothing was queued') as unknown,
      },
    });
  });
});
