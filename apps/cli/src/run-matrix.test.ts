import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  appError,
  fakeStudio,
  gen,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { FRAME, job, PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

afterEach(async () => {
  vi.useRealTimers();
  await stopFakeStudio();
});

/** A studio whose every submit is a turn of its own. */
const studio = () =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': (_input, call) => ({
        ...SUBMITTED,
        turnId: `trn_000000000${String(call)}`,
      }),
      '/rpc/jobs/list': () => [job({ state: 'done' })],
      '/rpc/frames/get': () => FRAME,
    }),
  );

const RUN = ['run', '--project', 'demo', '--prompt', 'a {red|blue} {cube|ball}'];

const submitted = (): Record<string, unknown>[] =>
  inputsOf('/rpc/generate/submit') as Record<string, unknown>[];

describe('onart run --expand', () => {
  it('submits one request per combination, every one on the same drawn seeds', async () => {
    const url = await studio();
    const { exitCode, json } = await gen([...RUN, '--expand', '--count', '2'], { ONART_URL: url });

    expect(exitCode).toBe(0);
    expect(submitted().map((request) => request.prompt)).toEqual([
      'a red cube',
      'a red ball',
      'a blue cube',
      'a blue ball',
    ]);
    const seeds = submitted().map((request) => request.seeds);
    expect(seeds[0]).toHaveLength(2);
    expect(new Set(seeds.map((one) => JSON.stringify(one))).size).toBe(1);
    expect(json).toMatchObject({
      projectId: PROJECT.id,
      turns: [{ prompt: 'a red cube' }, {}, {}, { prompt: 'a blue ball' }],
    });
  });

  it('leaves the braces alone without --expand, and a prompt with no group is one plain request', async () => {
    const url = await studio();
    await gen(RUN, { ONART_URL: url });
    const plain = await gen(['run', '--project', 'demo', '--prompt', 'a {cube}', '--expand'], {
      ONART_URL: url,
    });

    expect(submitted().map((request) => request.prompt)).toEqual([
      'a {red|blue} {cube|ball}',
      'a {cube}',
    ]);
    expect(plain.json).not.toHaveProperty('turns');
  });

  it('refuses a total above 64 frames before it calls the studio', async () => {
    const url = await studio();
    const { exitCode, json } = await gen([...RUN, '--expand', '--count', '17'], { ONART_URL: url });

    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'INVALID_INPUT', details: { limit: 64 } } });
    expect(submitted()).toEqual([]);
    expect(inputsOf('/rpc/threads/ensure')).toEqual([]);
  });

  it('refuses a combination with no text before it calls the studio', async () => {
    const url = await studio();
    const { exitCode } = await gen(['run', '--project', 'demo', '--prompt', '{red|}', '--expand'], {
      ONART_URL: url,
    });

    expect(exitCode).toBe(1);
    expect(submitted()).toEqual([]);
  });

  it('names the turns already queued when a later submit fails, so they are not repeated', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/threads/ensure': () => THREAD,
        '/rpc/generate/submit': (_input, call) =>
          call === 1 ? SUBMITTED : appError('INTERNAL', 500, 'broken'),
      }),
    );
    const { exitCode, json } = await gen([...RUN, '--expand'], { ONART_URL: url });

    expect(exitCode).not.toBe(0);
    expect(json).toMatchObject({ error: { details: { turnIds: [SUBMITTED.turnId] } } });
  });

  it('with --wait follows each turn and prints one report per combination', async () => {
    const url = await studio();
    const { exitCode, json } = await gen([...RUN, '--expand', '--wait'], { ONART_URL: url });

    expect(exitCode).toBe(0);
    const { turns } = json as { turns: { prompt: string; frames: unknown[] }[] };
    expect(turns.map((turn) => turn.prompt)).toHaveLength(4);
    expect(turns.every((turn) => turn.frames.length === 1)).toBe(true);
  });

  it('says the whole run’s limit, not 0 s, when a later turn meets the shared deadline already passed', async () => {
    // only the clock is faked: the first turn ends, and the clock jumps past the run's one deadline before the second begins
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/threads/ensure': () => THREAD,
        '/rpc/generate/submit': (_input, call) => ({
          ...SUBMITTED,
          turnId: `trn_000000000${String(call)}`,
        }),
        '/rpc/jobs/list': (_input, call) => {
          if (call === 1) {
            vi.setSystemTime(Date.now() + 120_000);
            return [job({ state: 'done' })];
          }
          return [job({ state: 'running' })];
        },
        '/rpc/frames/get': () => FRAME,
      }),
    );
    const { exitCode, json } = await gen([...RUN, '--expand', '--wait', '--wait-timeout', '60'], {
      ONART_URL: url,
    });

    expect(exitCode).toBe(3);
    expect((json.error as { message: string }).message).toContain('after 60 s');
  });
});
