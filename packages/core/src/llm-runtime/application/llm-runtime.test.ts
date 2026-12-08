import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { EXE, EXTERNAL, flush, HOME, QWEN, world } from '../../testing/llm-runtime-world.ts';
import { gpu } from '../../testing/scheduler-fixture.ts';

/** An `LLM_UNAVAILABLE` that says the studio’s runtime refused with this reason. */
const reasonOf = (reason: string) => ({ code: 'LLM_UNAVAILABLE', details: { reason } });

describe('the LLM runtime: start and calls', () => {
  describe('boot and load', () => {
    it('spawns nothing at boot or on a status look, and reaps a process a crashed studio left', async () => {
      const w = world();
      const facts = w.llama.factsOf(3100, EXE);
      w.llama.info.addForeign(facts, 9250);
      await w.records.write({
        pid: 3100,
        facts,
        port: 9250,
        model: QWEN,
        startedAt: facts.startedAt,
        logOffset: 0,
      });
      await w.runtime.boot();
      expect(w.llama.runs).toHaveLength(0);
      expect(w.llama.info.terminated).toEqual([3100]);
      expect(w.records.current).toBeUndefined();
      expect((await w.runtime.refresh()).state).toBe('stopped');
      await w.runtime.installed();
      expect(w.llama.runs).toHaveLength(0);
    });

    it('resolves the model once for a call: ensureReady’s reading is the one the call’s settings use', async () => {
      const w = world();
      await w.runtime.load();
      let resolves = 0;
      const resolve = w.catalog.resolve.bind(w.catalog);
      w.catalog.resolve = (id) => {
        resolves += 1;
        return resolve(id);
      };
      const settings = await w.runtime.call(undefined, () => w.runtime.clientSource());
      expect(settings).toMatchObject({ model: 'onart-llm' });
      expect(resolves).toBe(1);
      // outside a call the settings are read afresh
      await w.runtime.clientSource();
      expect(resolves).toBe(2);
    });

    it('loads the server, then calls it with the profile’s sampling and the alias', async () => {
      const w = world();
      await w.runtime.boot();
      await w.runtime.load();
      let inLease: { state: string; kind: string } | undefined;
      let settings: unknown;
      const result = await w.callHelper(1, async () => {
        inLease = w.queue().find((task) => task.kind === 'prompt');
        settings = await w.runtime.clientSource();
        return 'answer';
      });
      expect(result).toBe('answer');
      expect(inLease).toMatchObject({ state: 'running', kind: 'prompt' });
      expect(w.llama.runs).toHaveLength(1);
      expect(w.llama.runs[0]?.launch.args).toEqual(
        expect.arrayContaining([
          '-m',
          `${HOME}\\llm\\${QWEN}`,
          '--mmproj',
          `${HOME}\\llm\\mmproj-F16.gguf`,
          '--port',
          '9250',
          '-ngl',
          'all',
        ]),
      );
      expect(settings).toEqual({
        baseUrl: 'http://127.0.0.1:9250/v1',
        model: 'onart-llm',
        temperature: 0.7,
        sampling: { topP: 0.8, topK: 20, minP: 0, presencePenalty: 1 },
        contextTokens: 8192,
        timeoutMs: 60_000,
      });
      expect(w.runtime.status()).toMatchObject({
        source: 'studio',
        state: 'ready',
        model: QWEN,
        port: 9250,
      });
    });

    it('lays a call’s own sampling over the profile’s for that call alone, and gives an external server only the values the call moved', async () => {
      const w = world();
      await w.runtime.load();
      const own = await w.runtime.clientSource({ temperature: 1.1, topK: 64, minP: 0.05 });
      expect(own).toMatchObject({
        temperature: 1.1,
        sampling: { topP: 0.8, topK: 64, minP: 0.05, presencePenalty: 1 },
      });
      // the next call, and the model's own values, are untouched
      expect(await w.runtime.clientSource()).toMatchObject({
        temperature: 0.7,
        sampling: { topP: 0.8, topK: 20, minP: 0, presencePenalty: 1 },
      });

      const external = world({ source: 'external' });
      const other = await external.runtime.clientSource({ temperature: 1.1, topK: 64 });
      expect(other).toEqual({
        ...EXTERNAL,
        external: true,
        temperature: 1.1,
        sampling: { topK: 64 },
      });
      // a call that moved nothing sends nothing beyond the setting
      expect(await external.runtime.clientSource()).toEqual({ ...EXTERNAL, external: true });
    });

    it('uses the running server for the next call', async () => {
      const w = world();
      await w.runtime.load();
      await w.callHelper(1);
      await w.callHelper(2);
      expect(w.llama.runs).toHaveLength(1);
    });

    it('refuses an unload from the first step of a call’s turn, before it runs, and ends the server once the call is over', async () => {
      const w = world();
      await w.runtime.load();
      const release = w.parkNextLook(); // the call's check of the running model stops: it is in its turn, not yet running
      const call = w.callHelper(1, () => Promise.resolve('answer'));
      await flush();

      await expect(w.runtime.unload()).rejects.toMatchObject({ code: 'CONFLICT' });
      expect(w.llama.runs[0]?.exited).toBe(false);

      release();
      expect(await call).toBe('answer');
      await w.runtime.unload();
      expect(w.llama.runs[0]?.exited).toBe(true);
    });

    it('asks the lane for no memory for a call: a call never loads the server', async () => {
      const w = world();
      expect(await w.runtime.needMb()).toEqual({ needMb: 0, cooldown: false });
      await w.runtime.load();
      expect(await w.runtime.needMb()).toEqual({ needMb: 0, cooldown: false });
    });
  });

  describe('refused calls (pre-mortem 8)', () => {
    it('refuses with no-model when nothing is picked, and holds no cool-down', async () => {
      const w = world({ active: undefined });
      await expect(w.callHelper(1)).rejects.toMatchObject(reasonOf('no-model'));
      expect(w.queue()).toEqual([]);
      expect(w.llama.runs).toHaveLength(0);
      expect(w.runtime.status().state).toBe('no-model');
      // a frame starts at once: no timer is advanced
      w.sched.add(1);
      await flush();
      expect(w.sched.started).toHaveLength(1);
    });

    it('refuses with no-model when the picked file is gone, and with no-engine when the exe is missing', async () => {
      const w = world({ active: 'Gone-Q4_K_M.gguf' });
      await expect(w.callHelper(1)).rejects.toMatchObject(reasonOf('no-model'));
      const missing = world();
      missing.exists.value = false;
      await expect(missing.callHelper(1)).rejects.toMatchObject(reasonOf('no-engine'));
      expect(missing.queue()).toEqual([]);
      expect(missing.runtime.status().state).toBe('no-engine');
    });

    it('never asks the lane for memory for a call it will refuse', async () => {
      const w = world({ active: undefined });
      expect(await w.runtime.needMb()).toEqual({ needMb: 0, cooldown: false });
    });

    it('lets a failed start reject every call behind it with failed, never with unreachable, and cools nothing down', async () => {
      const w = world();
      w.llama.scripts.push({ exit: { code: 1 }, log: 'cudaMalloc failed: out of memory\n' });
      await expect(w.runtime.load()).rejects.toMatchObject(reasonOf('failed'));
      const first = w.callHelper(1);
      const second = w.callHelper(2);
      const third = w.callHelper(3);
      const results = Promise.allSettled([first, second, third]);
      await flush();
      const settled = await results;
      for (const one of settled) {
        expect(one.status).toBe('rejected');
        expect((one as PromiseRejectedResult).reason).toMatchObject(reasonOf('failed'));
      }
      expect((settled[1] as PromiseRejectedResult).reason).toMatchObject({
        details: { reason: 'failed', failure: 'out-of-memory' },
      });
      expect(w.llama.runs).toHaveLength(1);
      expect(w.queue()).toEqual([]);
      expect(w.runtime.status()).toMatchObject({ state: 'failed', reason: 'out-of-memory' });
      w.sched.add(1);
      await flush();
      expect(w.sched.started).toHaveLength(1);
      // and the next call's lease asks for no memory either
      expect(await w.runtime.needMb()).toEqual({ needMb: 0, cooldown: false });
    });
  });

  describe('the lease a call asks for', () => {
    it('is the queue’s own default for an external server, and no VRAM for a model the memory placed on the CPU', async () => {
      expect(await world({ source: 'external' }).runtime.needMb()).toEqual({});
      const cpu = world();
      await cpu.runtime.load('user', { cpu: true });
      expect(await cpu.runtime.needMb()).toEqual({ needMb: 0, cooldown: false });
    });

    it('asks no VRAM of an external server that does not answer, and the default of one that does', async () => {
      const down = world(
        { source: 'external' },
        { externalReachable: () => Promise.resolve(false) },
      );
      expect(await down.runtime.needMb()).toEqual({ needMb: 0, cooldown: false });
      const up = world({ source: 'external' }, { externalReachable: () => Promise.resolve(true) });
      expect(await up.runtime.needMb()).toEqual({});
      // a studio server asks no memory whether or not the external one answers
      const studio = world({}, { externalReachable: () => Promise.resolve(false) });
      expect(await studio.runtime.needMb()).toEqual({ needMb: 0, cooldown: false });
    });

    it('never unloads a frame model for a call to an external server, up or down: a room is judged for a load, not a call', async () => {
      for (const reachable of [false, true]) {
        const w = world(
          { source: 'external' },
          { externalReachable: () => Promise.resolve(reachable) },
        );
        w.sched.add(1); // a frame ran: its model is in VRAM
        await flush();
        w.sched.probe.reading = gpu(2000); // and the card is nearly full
        const call = w
          .callHelper(1, () =>
            reachable
              ? Promise.resolve('ok')
              : Promise.reject(
                  new AppError('LLM_UNAVAILABLE', 'cannot be reached', {
                    details: { kind: 'unreachable' },
                  }),
                ),
          )
          .then(
            () => 'answered',
            () => 'refused',
          );
        await flush();
        // The lease gives the GPU back at once (no cool-down): nothing to wait for.
        await flush();
        expect(await call).toBe(reachable ? 'answered' : 'refused');
        expect(w.sched.gpuEngine.calls.freed).toBe(0);
      }
    });

    it('lets a CPU call hold the lane no longer than the call, with no cool-down', async () => {
      const w = world();
      await w.runtime.load('user', { cpu: true });
      await w.callHelper(1);
      await flush();
      expect(w.queue()).toEqual([]);
      expect(w.llama.runs[0]?.launch.args).toEqual(
        expect.arrayContaining(['-ngl', '0', '--no-mmproj-offload', '--device', 'none']),
      );
    });

    it('does not touch an external server: no process, the configured address and no sampling', async () => {
      const w = world({ source: 'external' });
      const result = await w.callHelper(1, async () => w.runtime.clientSource());
      expect(result).toEqual({ ...EXTERNAL, external: true });
      expect(w.llama.runs).toHaveLength(0);
      expect(w.runtime.status()).toMatchObject({ source: 'external', state: 'stopped' });
    });
  });
});
