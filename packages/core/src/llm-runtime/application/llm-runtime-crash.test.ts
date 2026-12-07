import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { flush, world } from '../../testing/llm-runtime-world.ts';

describe('the LLM runtime: crashes and status', () => {
  describe('a crash during a call (pre-mortem 12)', () => {
    const fiveHundred = (): AppError =>
      new AppError('LLM_UNAVAILABLE', 'answered 500', { details: { status: 500 } });
    const dropped = (): AppError =>
      new AppError('LLM_UNAVAILABLE', 'cannot be reached', { details: { kind: 'unreachable' } });

    it.each([
      ['a 5xx answer', fiveHundred],
      ['a dropped connection', dropped],
    ])(
      'counts %s as a crash: the process is ended, and the next load starts a new one',
      async (_name, fail) => {
        const w = world();
        await w.runtime.load();
        await expect(w.callHelper(1, () => Promise.reject(fail()))).rejects.toMatchObject({
          code: 'LLM_UNAVAILABLE',
        });
        await flush();
        expect(w.llama.runs[0]?.exited).toBe(true);
        expect(w.runtime.status().state).toBe('stopped');
        await w.runtime.load();
        expect(w.llama.runs).toHaveLength(2);
      },
    );

    it('leaves the server stopped after a crash: nothing restarts it, and a call is refused not-loaded', async () => {
      const w = world();
      await w.runtime.load();
      await expect(w.callHelper(1, () => Promise.reject(dropped()))).rejects.toBeDefined();
      await flush();
      expect(w.runtime.status()).toMatchObject({ state: 'stopped' });
      await expect(w.callHelper(2)).rejects.toMatchObject({
        details: { reason: 'not-loaded' },
      });
      expect(w.llama.runs).toHaveLength(1);
    });

    it('reads the failure words from this run’s log and starts the model with --fit on after an out-of-memory', async () => {
      const w = world();
      await w.runtime.load();
      await expect(
        w.callHelper(1, () => {
          w.llama.writeLog('ggml: cudaMalloc failed: out of memory\n');
          return Promise.reject(fiveHundred());
        }),
      ).rejects.toBeDefined();
      await w.runtime.load();
      const args = w.llama.runs[1]?.launch.args ?? [];
      expect(args).toEqual(expect.arrayContaining(['--fit', 'on']));
      expect(args).not.toContain('-ngl');
    });

    it('does not mistake a 400, a timeout, a bad answer or a cancel for a crash', async () => {
      const w = world();
      await w.runtime.load();
      const errors = [
        new AppError('LLM_UNAVAILABLE', 'answered 400', { details: { status: 400 } }),
        new AppError('LLM_UNAVAILABLE', 'too slow', { details: { kind: 'timeout' } }),
        new AppError('LLM_BAD_OUTPUT', 'not JSON'),
        new AppError('CANCELLED', 'aborted'),
      ];
      for (const [index, error] of errors.entries()) {
        await expect(w.callHelper(index + 1, () => Promise.reject(error))).rejects.toBe(error);
      }
      await flush();
      expect(w.llama.runs).toHaveLength(1);
      expect(w.llama.runs[0]?.exited).toBe(false);
      expect(w.runtime.status().state).toBe('ready');
    });

    it('does not end anything for a failing external server', async () => {
      const w = world({ source: 'external' });
      await expect(w.callHelper(1, () => Promise.reject(dropped()))).rejects.toBeDefined();
      expect(w.llama.info.terminated).toEqual([]);
    });

    it('fails after the third crash in ten minutes', async () => {
      const w = world();
      for (let index = 0; index < 3; index += 1) {
        await w.runtime.load();
        await expect(
          w.callHelper(index + 1, () => Promise.reject(dropped())),
        ).rejects.toBeDefined();
        await flush();
      }
      expect(w.runtime.status()).toMatchObject({ state: 'failed', reason: 'crashed' });
    });
  });

  describe('status and events', () => {
    it('publishes each change once, with a stable since, and a snapshot that matches', async () => {
      const w = world();
      await w.runtime.load();
      await flush();
      const states = w.statuses.map((status) => status.state);
      expect(states).toEqual(expect.arrayContaining(['starting', 'ready']));
      expect(new Set(w.statuses.map((status) => JSON.stringify(status))).size).toBe(
        w.statuses.length,
      );
      expect(w.statuses.at(-1)).toEqual(w.runtime.status());
    });

    it('ends the process on stop and drops a pending change', async () => {
      const w = world();
      await w.runtime.load();
      await flush();
      w.runtime.applySettings();
      await w.runtime.stop();
      expect(w.llama.runs[0]?.exited).toBe(true);
      w.sched.timers.advance(10_000); // the load’s cool-down ends
      await flush();
      expect(w.queue().filter((task) => task.kind === 'load')).toEqual([]);
    });
  });
});
