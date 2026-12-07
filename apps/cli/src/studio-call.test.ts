import { CLIENT_HEADER } from '@onart/contracts';
import { FrameSchema, SubmitResultSchema } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { CliAbort } from './failure.ts';
import { ask, askChange, askPoll, succeed, withStudio } from './studio-call.ts';
import { fakeStudio, inputsOf, seen, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { FRAME, SUBMITTED as RAW_SUBMITTED, job } from './testing/fixtures.ts';
import { waitForTurn } from './wait.ts';

import type { CliEnvironment } from './environment.ts';
import type { Handler } from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

const SUBMITTED = SubmitResultSchema.parse(RAW_SUBMITTED);
const SETTINGS = { timeoutMs: 5000, pollMs: 5 };

/** An environment on `url` that records stderr. */
function envOn(url: string): { io: CliEnvironment; stderr: string[] } {
  const stderr: string[] = [];
  return {
    io: {
      env: { ONART_URL: url },
      cwd: 'E:\\MyStudio',
      stdout: () => undefined,
      stderr: (text) => stderr.push(text),
    },
    stderr,
  };
}

/** Never answers: a call to it ends only when the caller gives up. */
const silent: Handler = () => undefined;

describe('withStudio options', () => {
  const echo = studioRoutes({ '/rpc/jobs/list': () => [] });
  const listJobs = (ctx: Parameters<Parameters<typeof withStudio>[2]>[0]) =>
    ask(ctx, 'jobs.list', { safeParse: (data) => ({ success: true, data }) }, (client, options) =>
      client.jobs.list({}, options),
    ).then(() => {
      ctx.log('hello');
      return succeed({}, '');
    });

  it('defaults to the cli client and stderr as the log', async () => {
    const { io, stderr } = envOn(await fakeStudio(echo));
    await withStudio(io, 1000, listJobs);
    expect(seen[0]?.headers[CLIENT_HEADER]).toBe('cli');
    expect(stderr).toEqual(['hello\n']);
  });

  it('sends the given client name and logs to the given sink', async () => {
    const { io, stderr } = envOn(await fakeStudio(echo));
    const lines: string[] = [];
    await withStudio(io, 1000, listJobs, { client: 'mcp', log: (line) => lines.push(line) });
    expect(seen[0]?.headers[CLIENT_HEADER]).toBe('mcp');
    expect(lines).toEqual(['hello']);
    expect(stderr).toEqual([]);
  });
});

describe('the bound of a call', () => {
  it('cuts a plain call at --timeout but lets a call that changes the studio, and a poll of a --wait, run past it (a busy server)', async () => {
    const { io } = envOn(await fakeStudio(studioRoutes({})));
    const any = { safeParse: (data: unknown) => ({ success: true as const, data }) };
    // Both timers are armed at once and the bound's (1 ms) is due before ours (2 ms), so whatever the load the order is the same.
    const abortedAfterWaiting = (signal: AbortSignal): Promise<boolean> =>
      new Promise((resolve) => {
        setTimeout(() => {
          resolve(signal.aborted);
        }, 2);
      });
    const aborted: Record<string, boolean> = {};
    await withStudio(io, 1, async (ctx) => {
      aborted.plain = (await ask(ctx, 'x.plain', any, (_client, { signal }) =>
        abortedAfterWaiting(signal),
      )) as boolean;
      aborted.change = (await askChange(ctx, 'x.change', any, (_client, { signal }) =>
        abortedAfterWaiting(signal),
      )) as boolean;
      aborted.poll = (await askPoll(ctx, 'x.poll', any, (_client, { signal }) =>
        abortedAfterWaiting(signal),
      )) as boolean;
      return succeed({}, '');
    });
    expect(aborted).toEqual({ plain: true, change: false, poll: false });
  });
});

describe('cancellation', () => {
  it('ends a pending ask at once with the signal reason, and sends nothing else', async () => {
    const { io } = envOn(await fakeStudio(silent));
    const controller = new AbortController();
    const reason = new Error('cancelled by the client');
    const run = withStudio(
      io,
      30_000,
      (ctx) =>
        ask(ctx, 'jobs.list', { safeParse: (data) => ({ success: true, data }) }, (client, o) =>
          client.jobs.list({}, o),
        ).then(() => succeed({}, '')),
      { signal: controller.signal },
    );
    await waitFor(() => seen.length === 1, 'the ask to reach the studio');
    controller.abort(reason);
    // The studio never answers, so rejecting with the reason proves the abort did not wait for it.
    await expect(run).rejects.toBe(reason);
    expect(seen.map((request) => request.url)).toEqual(['/rpc/jobs/list']);
  });

  it('ends the wait loop on abort without a jobs.cancel', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/jobs/list': () => [job({ state: 'running' })],
        '/rpc/jobs/cancel': () => ({}),
      }),
    );
    const { io } = envOn(url);
    const controller = new AbortController();
    const run = withStudio(
      io,
      1000,
      (ctx) => waitForTurn(ctx, SUBMITTED, { timeoutMs: 60_000, pollMs: 20 }),
      { signal: controller.signal },
    );
    setTimeout(() => {
      controller.abort(new Error('stop'));
    }, 100);
    await expect(run).rejects.toSatisfy(
      (error: Error) => error.name === 'AbortError' || error.message === 'stop',
    );
    expect(inputsOf('/rpc/jobs/cancel')).toEqual([]);
  });

  it('without a signal a call and a wait behave as before', async () => {
    const { io } = envOn(
      await fakeStudio(
        studioRoutes({
          '/rpc/jobs/list': () => [job()],
          '/rpc/frames/get': () => FRAME,
        }),
      ),
    );
    const outcome = await withStudio(io, 1000, (ctx) => waitForTurn(ctx, SUBMITTED, SETTINGS));
    expect('error' in outcome).toBe(false);
    expect(FrameSchema.safeParse(FRAME).success).toBe(true);
  });
});

describe('onJobs', () => {
  it('is called once per poll with the turn id and the jobs', async () => {
    const { io } = envOn(
      await fakeStudio(
        studioRoutes({
          '/rpc/jobs/list': (_input, call) => [job({ state: call < 3 ? 'running' : 'done' })],
          '/rpc/frames/get': () => FRAME,
        }),
      ),
    );
    const polls: [string, string[]][] = [];
    await withStudio(io, 1000, (ctx) => waitForTurn(ctx, SUBMITTED, SETTINGS), {
      onJobs: (turnId, jobs) => polls.push([turnId, jobs.map((one) => one.state)]),
    });
    expect(polls).toEqual([
      [SUBMITTED.turnId, ['running']],
      [SUBMITTED.turnId, ['running']],
      [SUBMITTED.turnId, ['done']],
    ]);
  });

  it('a CliAbort still becomes the outcome', async () => {
    const { io } = envOn(await fakeStudio(studioRoutes({})));
    const outcome = await withStudio(io, 1000, (ctx) =>
      ask(ctx, 'jobs.list', { safeParse: (data) => ({ success: true, data }) }, (client, o) =>
        client.jobs.list({}, o),
      ).then(() => succeed({}, '')),
    );
    expect('error' in outcome).toBe(true);
    expect(new CliAbort(outcome as never)).toBeInstanceOf(Error);
  });
});
