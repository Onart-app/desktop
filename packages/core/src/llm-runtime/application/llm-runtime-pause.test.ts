import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { flush, world } from '../../testing/llm-runtime-world.ts';

// A pause kills the helper's start at once and holds it; on resume it runs again before the calls that waited behind it, and a
// cancel, an unload, a newer start or the studio's stop during the pause wins over the hold.

type World = ReturnType<typeof world>;

/** Waits by microtask hops until the server is starting: the fake never answers ready and its clock runs fast. */
const untilStarting = async (w: World): Promise<void> => {
  for (let hop = 0; hop < 200 && w.runtime.status().state !== 'starting'; hop += 1) {
    await Promise.resolve();
  }
};

/** A helper call whose work ends `CANCELLED` when its signal aborts and answers when `finish` is called. */
const heldCall = (w: World, n: number) => {
  const runs: { finish: (answer: string) => void }[] = [];
  const answer = w.runtime.leasedCall(
    {
      lease: {
        id: `llm_000000200${String(n)}`,
        kind: 'prompt',
        label: `call ${String(n)}`,
        author: 'user',
      },
    },
    (signal) =>
      new Promise<string>((resolve, reject) => {
        runs.push({ finish: resolve });
        signal.addEventListener('abort', () => {
          reject(new AppError('CANCELLED', 'The call was cancelled'));
        });
      }),
  );
  return { runs, answer };
};

describe('a pause and the helper start', () => {
  it('runs a start the pause killed again on resume, and answers the call queued behind it', async () => {
    const w = world();
    w.llama.scripts.push({ neverReady: true });
    const started = w.runtime.load();
    await untilStarting(w);
    const answer = w.callHelper(1, () => Promise.resolve('hi'));

    w.sched.scheduler.pause();
    await flush();
    expect(w.llama.runs[0]?.exited).toBe(true); // the pause puts the server out at once
    expect(w.queue().map((task) => task.state)).toEqual(['waiting', 'waiting']);

    w.sched.scheduler.resume();
    await started;
    await expect(answer).resolves.toBe('hi');
    expect(w.llama.runs).toHaveLength(2);
    expect(w.runtime.status()).toMatchObject({ state: 'ready' });
  });

  it('keeps a start that waits behind a running call, in its place before the call queued after it', async () => {
    const w = world();
    await w.runtime.load(); // a server runs: the calls are answered by it
    const first = heldCall(w, 1);
    await flush();
    const started = w.runtime.load('user', { restart: true });
    await flush();
    const last = w.callHelper(2, () => Promise.resolve(w.llama.runs.length));
    await flush();
    expect(w.queue().map((task) => task.state)).toEqual(['running', 'waiting', 'waiting']);

    w.sched.scheduler.pause();
    await flush();
    expect(w.llama.runs).toHaveLength(1);
    w.sched.scheduler.resume();
    await flush();
    first.runs[1]?.finish('first');
    await expect(first.answer).resolves.toBe('first');
    await started;
    await expect(last).resolves.toBe(2); // the restart ran before the call behind it
  });

  it.each([
    ['a cancel', (w: World) => w.runtime.cancelLoad()],
    ['an unload', (w: World) => w.runtime.unload()],
    ['the studio stopping', (w: World) => w.sched.scheduler.stop()],
  ])(
    'answers CANCELLED and never runs the held start on resume after %s during the pause',
    async (_what, take) => {
      const w = world();
      w.llama.scripts.push({ neverReady: true });
      const started = w.runtime.load();
      const refused = expect(started).rejects.toMatchObject({ code: 'CANCELLED' });
      await untilStarting(w);
      w.sched.scheduler.pause();
      await flush();

      await take(w);
      await refused;
      w.sched.scheduler.resume();
      await flush();
      expect(w.llama.runs).toHaveLength(1);
      expect(w.queue()).toEqual([]);
    },
  );

  it('replaces the held start with a newer one, which runs during the pause; resume does not run the old one', async () => {
    const w = world();
    w.llama.scripts.push({ neverReady: true });
    const old = w.runtime.load();
    const refused = expect(old).rejects.toMatchObject({ code: 'CANCELLED' });
    await untilStarting(w);
    w.sched.scheduler.pause();
    await flush();

    await w.runtime.load();
    await refused;
    expect(w.llama.runs).toHaveLength(2);
    expect(w.runtime.status()).toMatchObject({ state: 'ready' });

    w.sched.scheduler.resume();
    await flush();
    expect(w.llama.runs).toHaveLength(2);
  });

  it('never runs on resume a held start that a restart asked behind it outlived, after a cancel during the pause', async () => {
    const w = world();
    await w.runtime.load();
    const call = heldCall(w, 1);
    await flush();
    const first = w.runtime.load('user', { restart: true });
    const firstRefused = expect(first).rejects.toMatchObject({ code: 'CANCELLED' });
    await flush();
    const releaseLook = w.parkNextLook(); // the first restart's turn stops in its look at the settings
    call.runs[0]?.finish('done');
    await call.answer;
    await flush();
    const second = w.runtime.load('user', { restart: true });
    const secondRefused = expect(second).rejects.toMatchObject({ code: 'CANCELLED' });
    await flush();
    w.sched.scheduler.pause();
    await flush();

    w.runtime.cancelLoad();
    await secondRefused;
    releaseLook();
    await flush();
    w.sched.scheduler.resume();
    await flush();
    await firstRefused;
    expect(w.llama.runs).toHaveLength(1);
    expect(w.queue()).toEqual([]);
  });
});

describe('a pause that lands while a start reads its settings', () => {
  it('holds the start until resume, then runs it before the call asked during the pause', async () => {
    const w = world();
    const releaseLook = w.parkNextLook();
    const started = w.runtime.load(); // asked now: its look at the settings waits
    await flush();
    w.sched.clock.set(new Date(w.time.nowMs() + 1).toISOString()); // the pause lands after the ask
    w.sched.scheduler.pause();
    releaseLook();
    await flush();
    expect(w.llama.runs).toHaveLength(0); // its lease is made after the pause began, and still waits
    const answer = w.callHelper(1, () => Promise.resolve('hi'));
    await flush();
    expect(w.queue().map((task) => task.state)).toEqual(['waiting', 'waiting']);

    w.sched.scheduler.resume();
    await started;
    await expect(answer).resolves.toBe('hi'); // the call found the server the start brought up: it was not asked to start it
    expect(w.llama.runs).toHaveLength(1);
  });

  it('runs a start asked during the pause at once, whether its look is held or not', async () => {
    const w = world();
    w.sched.clock.set(new Date(w.time.nowMs() - 1).toISOString()); // one clock, as wired: the pause lands just before the ask
    w.sched.scheduler.pause();
    const releaseLook = w.parkNextLook();
    const started = w.runtime.load();
    await flush();
    releaseLook();
    await started;
    expect(w.llama.runs).toHaveLength(1);
    expect(w.runtime.status()).toMatchObject({ state: 'ready' });
  });
});
