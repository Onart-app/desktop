import { describe, expect, it } from 'vitest';

import { flush, id, partOf, setup } from '../../testing/scheduler-fixture.ts';

describe('hold (a caller with a reason of its own)', () => {
  it('lets the running job finish and holds the queue until resume; nothing is freed', async () => {
    const t = setup({ act: () => 'hold' });
    t.add(1);
    t.add(2);
    await flush();
    expect(t.scheduler.hold()).toMatchObject({ paused: true, running: id(1) });
    t.release(id(1));
    await flush();

    expect(t.state(1)).toBe('done');
    expect(t.state(2)).toBe('queued');
    expect(t.memory.asked).toEqual([]);
    expect(t.scheduler.status()).toMatchObject({
      paused: true,
      running: null,
      queued: 1,
      waitingGpu: 0,
      llm: [],
    });

    t.scheduler.resume();
    await flush();
    expect(t.started).toEqual([id(1), id(2)]);
  });
});

describe('resume asks the memory for the loads a pause took off', () => {
  it('does so when it releases a pause, not when it releases a plain hold', () => {
    const t = setup();
    t.scheduler.hold();
    t.scheduler.resume();
    expect(t.memory.gaveBack()).toBe(0);

    t.scheduler.pause();
    expect(t.memory.takeOffs()).toBe(1);
    expect(t.memory.gaveBack()).toBe(0);
    t.scheduler.resume();
    expect(t.memory.gaveBack()).toBe(1);
  });
});

describe('pause (puts the load out)', () => {
  const firstHolds = (job: string, attempt: number) =>
    job === id(1) && attempt === 1 ? ('hold' as const) : ('done' as const);

  it('interrupts the running job, which waits first with its attempt back and no error; resume runs it again, then the rest in order', async () => {
    const t = setup({ act: firstHolds });
    t.add(1);
    t.add(2);
    t.add(3);
    await flush();
    expect(t.jobs.findById(id(1))?.attempts).toBe(1);

    expect(t.scheduler.pause()).toMatchObject({ paused: true });
    await flush();

    expect(t.jobs.findById(id(1))).toMatchObject({ state: 'queued', attempts: 0 });
    expect(t.jobs.findById(id(1))?.error).toBeUndefined();
    expect(t.jobs.findById(id(1))?.startedAt).toBeUndefined();
    expect(t.scheduler.status()).toMatchObject({ paused: true, running: null, queued: 3 });
    expect(t.started).toEqual([id(1)]); // nothing else began
    expect(t.errors).toEqual([]);

    t.scheduler.resume();
    await flush();
    expect(t.started).toEqual([id(1), id(1), id(2), id(3)]);
    expect([1, 2, 3].map((n) => t.state(n))).toEqual(['done', 'done', 'done']);
    expect(t.jobs.findById(id(1))?.attempts).toBe(1);
  });

  it('leaves a job that ended by itself in the same breath as it was: done, never put back', async () => {
    const t = setup({ act: () => 'hold-done' });
    t.add(1);
    t.add(2);
    await flush();
    t.scheduler.pause();
    t.release(id(1));
    await flush();

    expect(t.state(1)).toBe('done');
    expect(t.state(2)).toBe('queued');
    expect(t.started).toEqual([id(1)]);
  });

  it('ends a job cancelled before the pause, or after it, as cancelled: a cancel wins', async () => {
    const t = setup({ act: firstHolds });
    t.add(1);
    t.add(2);
    await flush();
    t.scheduler.cancel(id(1));
    t.scheduler.pause();
    await flush();
    expect(t.state(1)).toBe('cancelled');

    const u = setup({ act: firstHolds });
    u.add(1);
    u.add(2);
    await flush();
    u.scheduler.pause();
    u.scheduler.cancel(id(1));
    await flush();
    expect(u.state(1)).toBe('cancelled');
    expect(u.scheduler.status()).toMatchObject({ paused: true, running: null, queued: 1 });
    u.scheduler.resume();
    await flush();
    expect(u.started).toEqual([id(1), id(2)]);
  });

  it('takes back an automatic load that waited behind the running job; resume asks for it again', async () => {
    const t = setup({
      absent: [partOf('b').key],
      parts: (model) => [partOf(model)],
      auto: { diffusion: true },
      act: firstHolds,
    });
    t.add(1);
    await flush();
    t.add(2, { model: 'b' });
    await flush();
    expect(t.state(2)).toBe('waiting_model');

    t.scheduler.pause();
    await flush();
    expect(t.state(1)).toBe('queued');
    expect(t.memory.asked).toEqual([]);

    t.scheduler.resume();
    await flush();
    expect(t.memory.asked).toHaveLength(1);
    expect(t.state(2)).toBe('done');
  });

  it('takes a load in flight off with the memory, keeps the job reloadable, and resume asks again and runs it', async () => {
    const t = setup({
      absent: [partOf('b').key],
      parts: (model) => [partOf(model)],
      auto: { diffusion: true },
    });
    t.memory.holdNext();
    t.add(1, { model: 'b' });
    await flush();
    expect(t.memory.asked).toHaveLength(1);
    expect(t.scheduler.status().running).toBeNull();

    t.scheduler.pause();
    await flush();
    expect(t.memory.takeOffs()).toBe(1);
    expect(t.state(1)).toBe('waiting_model');
    expect(t.jobs.findById(id(1))?.waitingFor).toMatchObject({ auto: true, loading: false });

    t.scheduler.resume();
    await flush();
    expect(t.memory.asked).toHaveLength(2); // the job's own load comes back by itself
    expect(t.started).toEqual([id(1)]);
    expect(t.errors).toEqual([]);
  });

  it('starts no automatic load of a waiting job while paused; resume loads and runs it', async () => {
    const t = setup({
      absent: [partOf('b').key],
      parts: (model) => [partOf(model)],
      auto: { diffusion: true },
    });
    t.scheduler.pause();
    t.add(1, { model: 'b' });
    await flush();
    expect(t.memory.asked).toEqual([]);
    expect(t.state(1)).toBe('waiting_model');

    t.scheduler.resume();
    await flush();
    expect(t.memory.asked).toHaveLength(1);
    expect(t.started).toEqual([id(1)]);
  });
});
