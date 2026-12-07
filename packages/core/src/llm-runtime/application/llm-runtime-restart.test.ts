import { describe, expect, it } from 'vitest';

import { flush, QWEN, world } from '../../testing/llm-runtime-world.ts';

/** An `LLM_UNAVAILABLE` that says the studio’s runtime refused with this reason. */
const reasonOf = (reason: string) => ({ code: 'LLM_UNAVAILABLE', details: { reason } });

describe('the LLM runtime: a restart load', () => {
  it('forgets a sticky failure and starts afresh in a load lease', async () => {
    const w = world();
    w.llama.scripts.push({ exit: { code: 1 }, log: 'failed to load model\n' });
    await expect(w.runtime.load()).rejects.toMatchObject(reasonOf('failed'));
    expect(w.runtime.status().state).toBe('failed');
    const restarted = w.runtime.load('user', { restart: true });
    await flush();
    await restarted;
    await flush();
    expect(w.llama.runs).toHaveLength(2);
    expect(w.runtime.status()).toMatchObject({ state: 'ready' });
    expect(w.runtime.status().reason).toBeUndefined();
  });

  it('restarts a healthy server too, and judges its room with the server it replaces ended', async () => {
    // the running server holds 6000 MB of the card; the restart reads the 8000 MB free only once it has ended
    const w = world({}, { serverMb: 6000 });
    await w.runtime.load();
    await w.runtime.load('user', { restart: true });
    await flush();
    expect(w.llama.runs).toHaveLength(2);
    expect(w.llama.runs[0]?.exited).toBe(true);
  });

  it('asks for one restart, not two, when the waiting lease’s turn begins during the restart’s look', async () => {
    const w = world({ active: QWEN }, { hold: true });
    await w.runtime.load();
    w.sched.add(1);
    await flush();
    // a load waits behind the frame job; the restart is asked while it waits
    const loading = w.runtime.load();
    await flush();
    const unpark = w.parkNextLook();
    const restarted = w.runtime.load('user', { restart: true });
    await flush();
    // the lane frees and the waiting load takes its turn while the restart is still looking
    w.sched.release('job_0000000001');
    await flush();
    expect(w.llama.runs).toHaveLength(1);
    unpark();
    await restarted;
    await loading;
    await flush();
    // the waiting load started the model; the restart’s own lease restarted it once
    expect(w.llama.runs).toHaveLength(2);
    expect(w.llama.runs[0]?.exited).toBe(true);
    expect(w.runtime.status()).toMatchObject({ state: 'ready', model: QWEN });
    w.sched.timers.advance(6000); // the lane’s cool-down after the last lease ends
    await flush();
    expect(w.queue()).toEqual([]);
  });

  it('is a conflict with an external server', async () => {
    const w = world({ source: 'external' });
    await expect(w.runtime.load('user', { restart: true })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });
});
