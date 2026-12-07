import { describe, expect, it } from 'vitest';

import { flush, GEMMA, QWEN, world } from '../../testing/llm-runtime-world.ts';

// The memory parks the helper to give its VRAM to a frame; a call starts it again by itself, in both modes;
// «Мовні моделі: Автоматично» also starts an absent server for a call and restarts a stale one; the placement `ram` is the CPU.

/** The argument list the n-th fake process was started with. */
const argsOf = (w: ReturnType<typeof world>, run = 0): readonly string[] =>
  w.llama.runs[run]?.launch.args ?? [];

describe('the LLM runtime: park, calls that start the server, the CPU', () => {
  it('a parked server is stopped by us and comes back with the next call, in the manual mode too, naming the caller', async () => {
    const w = world();
    await w.runtime.load();
    await w.runtime.park();
    await flush();
    expect(w.llama.runs[0]?.exited).toBe(true);
    expect(w.runtime.status().state).toBe('stopped');
    expect(w.runtime.parked()).toBe(true);

    const answer = await w.callHelper(1, () => Promise.resolve('hi'));
    expect(answer).toBe('hi');
    expect(w.llama.runs).toHaveLength(2);
    expect(w.runtime.parked()).toBe(false);
    expect(w.runtime.cause()).toMatchObject({ kind: 'auto', by: 'user' });
    // a load lease went first, then the call's own
    expect(w.statuses.map((status) => status.state)).toContain('ready');

    // an explicit unload ends a park: the next call finds the server stopped and refused
    await w.runtime.park();
    await w.runtime.unload();
    expect(w.runtime.parked()).toBe(false);
    await expect(w.callHelper(2)).rejects.toMatchObject({ details: { reason: 'not-loaded' } });
  });

  it('a comeback start that is taken off (a pause) leaves the helper parked, so the call that follows still starts it', async () => {
    const w = world();
    await w.runtime.load();
    await w.runtime.park();
    await flush();
    w.llama.scripts.push({ neverReady: true });
    const loading = w.runtime.load();
    const refused = expect(loading).rejects.toMatchObject({ code: 'CANCELLED' });
    for (let hop = 0; hop < 200 && w.runtime.status().state !== 'starting'; hop += 1) {
      await Promise.resolve();
    }
    expect(w.runtime.cancelLoad()).toBe(true);
    await refused;
    await flush();
    expect(w.runtime.status()).toMatchObject({ state: 'stopped' });
    expect(w.runtime.parked()).toBe(true);

    expect(await w.callHelper(1, () => Promise.resolve('hi'))).toBe('hi');
  });

  it('under «Автоматично» a call starts an absent server first; manual refuses it, and a load that is refused is the call’s failure', async () => {
    const auto = world({}, { auto: true });
    expect(await auto.callHelper(1, () => Promise.resolve('hi'))).toBe('hi');
    expect(auto.llama.runs).toHaveLength(1);
    expect(auto.runtime.cause()).toMatchObject({ kind: 'auto', by: 'user' });

    const manual = world();
    await expect(manual.callHelper(1)).rejects.toMatchObject({ details: { reason: 'not-loaded' } });
    expect(manual.llama.runs).toHaveLength(0);

    const tight = world({}, { auto: true, freeMb: 100 }); // no room for the server
    await expect(tight.callHelper(1)).rejects.toMatchObject({ code: 'GPU_BUSY' });
    expect(tight.queue()).toEqual([]);
  });

  it('under «Автоматично» a stale server is restarted on the chosen model before the call; manual keeps answering from the old one', async () => {
    const auto = world({}, { auto: true });
    await auto.runtime.load();
    await auto.change({ active: GEMMA });
    expect(auto.runtime.status()).toMatchObject({ stale: true });
    await auto.callHelper(1);
    expect(auto.llama.runs).toHaveLength(2);
    expect(auto.runtime.status()).toMatchObject({ state: 'ready', model: GEMMA });

    const manual = world();
    await manual.runtime.load();
    await manual.change({ active: GEMMA });
    await manual.callHelper(1);
    expect(manual.llama.runs).toHaveLength(1);
    expect(manual.runtime.status()).toMatchObject({ model: QWEN });
  });

  it('a helper parked while a call waits comes back inside the call’s own lease: the call is answered, not refused', async () => {
    const w = world({}, { hold: true });
    await w.runtime.load();
    w.sched.add(1); // a frame holds the lane
    await flush();
    const call = w.callHelper(1, () => Promise.resolve('hi'));
    await flush();
    await w.runtime.park(); // recovery parks the helper while the call waits
    w.sched.release('job_0000000001');
    expect(await call).toBe('hi');
    expect(w.llama.runs).toHaveLength(2);
  });

  it('the placement alone decides the device: `ram` starts the server with --device none, and a change of it restarts the server', async () => {
    const w = world();
    await w.runtime.load('user', { cpu: true });
    expect(argsOf(w)).toEqual(expect.arrayContaining(['--device', 'none']));
    await w.runtime.load('user', { cpu: false });
    await flush();
    expect(w.llama.runs).toHaveLength(2);
    expect(argsOf(w, 1)).not.toContain('none');
    expect(w.llama.runs[0]?.exited).toBe(true);
  });

  it('a call that starts the helper starts it where its place says: the switch has no say', async () => {
    const w = world({}, { auto: true, place: 'ram' });
    await w.callHelper(1, () => Promise.resolve('hi'));
    expect(argsOf(w)).toEqual(expect.arrayContaining(['--device', 'none']));
  });

  it('a call at «Авто» with no room on the card starts the helper on the processor, and is answered', async () => {
    const w = world({}, { auto: true, place: 'auto', freeMb: 100 });
    expect(await w.callHelper(1, () => Promise.resolve('hi'))).toBe('hi');
    expect(argsOf(w)).toEqual(expect.arrayContaining(['--device', 'none']));
  });
});
