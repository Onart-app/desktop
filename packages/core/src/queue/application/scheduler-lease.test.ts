import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { flush, id, setup } from '../../testing/scheduler-fixture.ts';

import type { LeaseInfo } from './scheduler-lease.ts';

describe('the GPU lease', () => {
  const lease = (n: number, over: Partial<LeaseInfo> = {}): { lease: LeaseInfo } => ({
    lease: {
      id: `llm_000000000${String(n)}`,
      kind: 'prompt',
      label: `call ${String(n)}`,
      author: 'user',
      ...over,
    },
  });
  const llm = (t: ReturnType<typeof setup>) => t.scheduler.status().llm;

  it('waits for the running job, goes before the queued ones, and gives the lane back when it ends', async () => {
    const t = setup({ act: () => 'hold' });
    t.add(1);
    t.add(2);
    await flush();
    const ran: string[] = [];
    const leased = t.scheduler.withGpu(() => {
      ran.push('llm');
      return Promise.resolve('ok');
    }, lease(1));
    await flush();
    expect(t.scheduler.status()).toMatchObject({ running: id(1) });
    expect(llm(t)).toMatchObject([{ id: 'llm_0000000001', state: 'waiting', label: 'call 1' }]);
    expect(ran).toEqual([]);

    t.release(id(1));
    await flush();
    expect(ran).toEqual(['llm']);
    await expect(leased).resolves.toBe('ok');
    expect(llm(t)).toEqual([]);
    expect(t.started).toEqual([id(1), id(2)]);
  });

  it('publishes each step in queue.status: waiting, running, gone', async () => {
    const t = setup();
    let finish: (() => void) | undefined;
    const leased = t.scheduler.withGpu(
      () =>
        new Promise<number>((resolve) => {
          finish = () => {
            resolve(7);
          };
        }),
      lease(1, { kind: 'describe', author: 'agent' }),
    );
    await flush();
    expect(llm(t)).toMatchObject([{ state: 'running', kind: 'describe', author: 'agent' }]);
    finish?.();
    await expect(leased).resolves.toBe(7);
    await flush();
    const states = t.bus.events.flatMap((event) =>
      event.type === 'queue.status' ? [event.data.llm.map((task) => task.state).join()] : [],
    );
    expect(states).toEqual(['waiting', 'running', '']);
  });

  it('lists the one that holds the lane first, then the waiting ones in arrival order', async () => {
    const t = setup();
    let finish: (() => void) | undefined;
    const first = t.scheduler.withGpu(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      lease(1),
    );
    const second = t.scheduler.withGpu(() => Promise.resolve(2), lease(2));
    const third = t.scheduler.withGpu(() => Promise.resolve(3), lease(3));
    await flush();
    expect(llm(t).map((task) => [task.id.slice(-1), task.state])).toEqual([
      ['1', 'running'],
      ['2', 'waiting'],
      ['3', 'waiting'],
    ]);
    finish?.();
    await first;
    await expect(second).resolves.toBe(2);
    await expect(third).resolves.toBe(3);
    expect(llm(t)).toEqual([]);
  });

  it('drops a call aborted while it waits at once, and the queue goes on', async () => {
    const t = setup({ act: () => 'hold' });
    t.add(1);
    t.add(2);
    await flush();
    const controller = new AbortController();
    const leased = t.scheduler.withGpu(() => Promise.resolve('never'), {
      ...lease(1),
      signal: controller.signal,
    });
    await flush();
    expect(llm(t)).toHaveLength(1);
    // the expectation is attached before the lease settles, so its rejection is never unhandled
    const refused = expect(leased).rejects.toMatchObject({ code: 'CANCELLED' });
    controller.abort();
    await refused;
    expect(llm(t)).toEqual([]);
    t.release(id(1));
    await flush();
    expect(t.started).toEqual([id(1), id(2)]);
  });

  it('refuses a call whose signal is already aborted and a live duplicate id', async () => {
    const t = setup({ act: () => 'hold' });
    t.add(1);
    await flush();
    const controller = new AbortController();
    controller.abort();
    await expect(
      t.scheduler.withGpu(() => Promise.resolve(0), { ...lease(1), signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(llm(t)).toEqual([]);

    const live = t.scheduler.withGpu(() => Promise.resolve(1), lease(1));
    await expect(t.scheduler.withGpu(() => Promise.resolve(2), lease(1))).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(t.scheduler.cancelLease('llm_0000000001')).toBe(true);
    await expect(live).rejects.toMatchObject({ code: 'CANCELLED' });
  });

  describe('cancelLease', () => {
    it('drops a waiting call: the caller gets CANCELLED at once, the task never runs, the queue goes on', async () => {
      const t = setup({ act: () => 'hold' });
      t.add(1);
      t.add(2);
      await flush();
      let ran = false;
      const leased = t.scheduler.withGpu(() => {
        ran = true;
        return Promise.resolve('never');
      }, lease(1));
      await flush();
      const refused = expect(leased).rejects.toMatchObject({ code: 'CANCELLED' });
      expect(t.scheduler.cancelLease('llm_0000000001')).toBe(true);
      await refused;
      expect(llm(t)).toEqual([]);
      t.release(id(1));
      await flush();
      expect(ran).toBe(false);
      expect(t.started).toEqual([id(1), id(2)]);
      expect(t.scheduler.cancelLease('llm_0000000001')).toBe(false);
    });

    it('aborts a running call through its signal, answers CANCELLED, and then the row is gone', async () => {
      const t = setup();
      let seen: AbortSignal | undefined;
      const leased = t.scheduler.withGpu(
        (signal) =>
          new Promise<string>((_resolve, reject) => {
            seen = signal;
            signal.addEventListener('abort', () => {
              reject(new AppError('CANCELLED', 'aborted'));
            });
          }),
        lease(1),
      );
      await flush();
      expect(llm(t)).toMatchObject([{ state: 'running' }]);
      const refused = expect(leased).rejects.toMatchObject({ code: 'CANCELLED' });
      expect(t.scheduler.cancelLease('llm_0000000001')).toBe(true);
      await refused;
      expect(seen?.aborted).toBe(true);
      expect(llm(t)).toEqual([]);
      expect(t.scheduler.cancelLease('llm_0000000001')).toBe(false);
    });

    it('knows nothing of an id it has not seen', () => {
      expect(setup().scheduler.cancelLease('llm_0000000009')).toBe(false);
    });
  });

  it('on stop drops the waiting calls and aborts the running one', async () => {
    const t = setup();
    const running = t.scheduler.withGpu(
      (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new AppError('CANCELLED', 'aborted'));
          });
        }),
      lease(1),
    );
    const waiting = t.scheduler.withGpu(() => Promise.resolve('never'), lease(2));
    const refused = [
      expect(running).rejects.toMatchObject({ code: 'CANCELLED' }),
      expect(waiting).rejects.toMatchObject({ code: 'CANCELLED' }),
    ];
    await flush();
    await t.scheduler.stop();
    await Promise.all(refused);
    expect(llm(t)).toEqual([]);
  });
});
