import { describe, expect, it } from 'vitest';

import { flush, GEMMA, HOME, QWEN, world } from '../../testing/llm-runtime-world.ts';

// The studio's server is loaded only by an act (the user's, an agent's, or the setting's for a job or call);
// a settings change never starts or stops it, and a call never starts it.

/**
 * Waits by microtask hops until the server is starting: the fake never answers ready and its clock runs fast, so a timeout
 * would come within one `flush` (a macrotask).
 */
const untilStarting = async (w: { runtime: { status(): { state: string } } }): Promise<void> => {
  for (let hop = 0; hop < 200 && w.runtime.status().state !== 'starting'; hop += 1) {
    await Promise.resolve();
  }
};

describe('the LLM runtime: a load is an act, not a side effect', () => {
  it('marks a running server stale when the settings name another model, and starts and stops nothing', async () => {
    const w = world();
    await w.runtime.load();
    await flush();
    const first = w.llama.runs[0];
    await w.change({ active: GEMMA });
    expect(w.queue().filter((task) => task.state === 'waiting')).toEqual([]);
    expect(first?.exited).toBe(false);
    expect(w.llama.runs).toHaveLength(1);
    expect(w.runtime.status()).toMatchObject({ state: 'ready', model: QWEN, stale: true });
  });

  it('restarts a running server at once when the layers on the card change, with -ngl N, and again with the fit when they are forgotten', async () => {
    const w = world();
    await w.runtime.load();
    await flush();
    expect(w.llama.runs[0]?.launch.args.slice(-2)).toEqual(['-ngl', 'all']);
    await w.change({ models: { [QWEN]: { gpuLayers: 7 } } });
    await w.runtime.settled();
    await flush();
    expect(w.llama.runs).toHaveLength(2);
    expect(w.llama.runs[0]?.exited).toBe(true);
    expect(w.llama.runs[1]?.launch.args.slice(-2)).toEqual(['-ngl', '7']);
    expect(w.runtime.status()).toMatchObject({ state: 'ready' });
    expect(w.runtime.status().stale).toBeFalsy();
    await w.change({ models: {} });
    await w.runtime.settled();
    await flush();
    expect(w.llama.runs[2]?.launch.args.slice(-2)).toEqual(['-ngl', 'all']);
  });

  it('stores the layers of a server that is not running and starts nothing', async () => {
    const w = world();
    await w.change({ models: { [QWEN]: { gpuLayers: 7 } } });
    await w.runtime.settled();
    expect(w.llama.runs).toHaveLength(0);
    expect(w.queue()).toEqual([]);
    await w.runtime.load();
    await flush();
    expect(w.llama.runs[0]?.launch.args.slice(-2)).toEqual(['-ngl', '7']);
  });

  it('refuses a call while the server is stopped with not-loaded, and queues no load', async () => {
    const w = world();
    await expect(w.callHelper(1)).rejects.toMatchObject({
      code: 'LLM_UNAVAILABLE',
      details: { reason: 'not-loaded' },
    });
    expect(w.queue()).toEqual([]);
    expect(w.llama.runs).toHaveLength(0);
  });

  it('cancels a starting load: its recorded process is ended, and the state reads stopped', async () => {
    const w = world();
    w.llama.scripts.push({ neverReady: true });
    const loading = w.runtime.load();
    const refused = expect(loading).rejects.toMatchObject({ code: 'CANCELLED' });
    await untilStarting(w);
    expect(w.runtime.status().state).toBe('starting');
    expect(w.runtime.cancelLoad()).toBe(true);
    await refused;
    await flush();
    expect(w.llama.runs[0]?.exited).toBe(true);
    expect(w.llama.info.terminated).toEqual([w.llama.runs[0]?.pid]);
    expect(w.records.current).toBeUndefined();
    expect(w.runtime.status()).toMatchObject({ state: 'stopped' });
  });

  it('keeps the load time and the VRAM a start took at ready with its model file, and drops them with the file', async () => {
    // the card loses 5000 MB while our server runs: the VRAM it took is the reading after the spawn less the one before
    const w = world({}, { serverMb: 5000 });
    await w.runtime.load();
    const load = await w.runtime.lastLoad(QWEN);
    expect(load?.deltaMb).toBe(5000);
    expect(load?.loadMs).toBeGreaterThanOrEqual(0);
    w.files.remove(`${HOME}\\llm\\${QWEN}`);
    await w.runtime.installed();
    expect(w.loads.table).toEqual({});
    expect(await w.runtime.lastLoad(QWEN)).toBeUndefined();
  });
});
