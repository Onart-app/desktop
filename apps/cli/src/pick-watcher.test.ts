import { afterEach, describe, expect, it } from 'vitest';

import { sleep, watchPicks } from './pick-watcher.ts';
import { withStudio } from './studio-call.ts';
import { eventStream, fakeStudio, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { THREAD } from './testing/fixtures.ts';
import { succeed } from './studio-call.ts';

import type { CliEnvironment } from './environment.ts';

afterEach(stopFakeStudio);

const io = (url: string): CliEnvironment => ({
  env: { ONART_URL: url },
  cwd: 'E:\\MyStudio',
  stdout: () => undefined,
  stderr: () => undefined,
});

describe('watchPicks and a signal', () => {
  it('an abort during a long wait ends it at once and closes the stream', async () => {
    const stream = eventStream(studioRoutes({}));
    const url = await fakeStudio(stream.handler);
    const controller = new AbortController();
    const reason = new Error('cancelled');
    let waitBegan: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => {
      waitBegan = resolve;
    });
    const run = withStudio(
      io(url),
      1000,
      async (ctx) => {
        const watcher = await watchPicks(ctx, 'user', THREAD.id, 10);
        try {
          const wait = watcher.wait(600_000);
          waitBegan();
          await wait;
        } finally {
          watcher.close();
        }
        return succeed({}, '');
      },
      { signal: controller.signal },
    );
    // Abort only once the stream is open and the wait has begun, told by the code itself: the server seeing the request
    // (`stream.opened()`) comes before the client has the stream, and a timer raced it on a loaded machine.
    // The wait is a 10-minute one, so an abort that did not end it at once fails by the test's own timeout.
    await waiting;
    controller.abort(reason);
    await expect(run).rejects.toBe(reason);
    expect(stream.opened()).toBe(1);
  });

  it('without a signal a wait still times out as before', async () => {
    const stream = eventStream(studioRoutes({}));
    const url = await fakeStudio(stream.handler);
    const outcome = await withStudio(io(url), 1000, async (ctx) => {
      const watcher = await watchPicks(ctx, 'user', THREAD.id, 10);
      try {
        return succeed({ wake: await watcher.wait(50) }, '');
      } finally {
        watcher.close();
      }
    });
    expect(outcome).toMatchObject({ result: { wake: 'timeout' } });
  });
});

describe('sleep', () => {
  it('rejects with the reason at once on abort, also when already aborted', async () => {
    const controller = new AbortController();
    const pending = sleep(60_000, controller.signal);
    controller.abort(new Error('now'));
    await expect(pending).rejects.toThrow('now');
    await expect(sleep(60_000, controller.signal)).rejects.toThrow('now');
    await expect(sleep(5)).resolves.toBeUndefined();
  });
});
