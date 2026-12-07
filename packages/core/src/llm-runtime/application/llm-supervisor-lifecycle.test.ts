import { describe, expect, it } from 'vitest';

import {
  failedWith,
  flush,
  makeSupervisorWorld,
  QWEN,
  SUPERVISOR_EXE as EXE,
} from '../testing/index.ts';

describe('the llama-server supervisor after it started', () => {
  const setup = makeSupervisorWorld;

  describe('crashes', () => {
    it('turns a crash of a ready server into stopped; the next call starts it again', async () => {
      const t = setup();
      await t.supervisor.ensure(QWEN);
      t.llama.runs[0]?.crash(139);
      await flush();
      expect(t.supervisor.status().state).toBe('stopped');
      expect(t.records.current).toBeUndefined();
      await expect(t.supervisor.ensure(QWEN)).resolves.toBe(9250);
      expect(t.llama.runs).toHaveLength(2);
    });

    it('keeps the record of a wedged server that could not be ended after a failed call', async () => {
      const t = setup();
      await t.supervisor.ensure(QWEN);
      const wedged = t.llama.runs[0];
      t.llama.info.terminate = () => Promise.reject(new Error('access denied'));
      await t.supervisor.noteCallFailure();
      expect(t.supervisor.status().state).toBe('stopped');
      expect(wedged?.exited).toBe(false);
      expect(t.records.current).toMatchObject({ pid: wedged?.pid });
      await expect(t.supervisor.ensure(QWEN)).rejects.toMatchObject(failedWith('other'));
      expect(t.llama.runs).toHaveLength(1);
      expect(t.records.current).toMatchObject({ pid: wedged?.pid });
    });

    it('fails with crashed on the third crash within ten minutes, and stays failed', async () => {
      const t = setup();
      for (let index = 0; index < 2; index += 1) {
        await t.supervisor.ensure(QWEN);
        t.llama.runs[index]?.crash(1);
        await flush();
        expect(t.supervisor.status().state).toBe('stopped');
      }
      await t.supervisor.ensure(QWEN);
      t.llama.runs[2]?.crash(1);
      await flush();
      expect(t.supervisor.status()).toMatchObject({ state: 'failed', reason: 'crashed' });
      await expect(t.supervisor.ensure(QWEN)).rejects.toMatchObject(failedWith('crashed'));
      expect(t.llama.runs).toHaveLength(3);
    });

    it('forgets crashes older than ten minutes', async () => {
      const t = setup();
      for (let index = 0; index < 4; index += 1) {
        await t.supervisor.ensure(QWEN);
        t.llama.runs[index]?.crash(1);
        await flush();
        t.time.advance(6 * 60_000);
      }
      expect(t.supervisor.status().state).toBe('stopped');
    });

    it('counts a 5xx or dropped connection during a call as a crash: the process is ended, the next call restarts it', async () => {
      const t = setup();
      await t.supervisor.ensure(QWEN);
      await t.supervisor.noteCallFailure();
      expect(t.llama.info.terminated).toEqual([t.llama.runs[0]?.pid]);
      expect(t.supervisor.status().state).toBe('stopped');
      expect(t.records.current).toBeUndefined();
      await t.supervisor.ensure(QWEN);
      expect(t.llama.runs).toHaveLength(2);
    });

    it('reads the failure words from the run’s log offset after such a crash, and drops -ngl all after an out-of-memory', async () => {
      const t = setup();
      await t.supervisor.ensure(QWEN);
      // Photoshop took the VRAM while the model slept; the reload inside the call ran out of memory
      t.llama.writeLog('ggml: cudaMalloc failed: out of memory\n');
      await t.supervisor.noteCallFailure();
      await t.supervisor.ensure(QWEN);
      const args = t.llama.runs[1]?.launch.args ?? [];
      expect(args).toEqual(expect.arrayContaining(['--fit', 'on']));
    });

    it('does not blame a new model for an old out-of-memory in the log', async () => {
      const t = setup();
      t.llama.writeLog('cudaMalloc failed: out of memory\n');
      await t.supervisor.ensure(QWEN);
      await t.supervisor.noteCallFailure();
      await t.supervisor.ensure(QWEN);
      expect(t.llama.runs[1]?.launch.args).toEqual(expect.arrayContaining(['-ngl', 'all']));
    });

    it('ignores a call failure when nothing is running or the server is not ready', async () => {
      const t = setup();
      await t.supervisor.noteCallFailure();
      expect(t.supervisor.status().state).toBe('stopped');
      t.llama.scripts.push({ exit: { code: 1 } });
      await expect(t.supervisor.ensure(QWEN)).rejects.toBeDefined();
      await t.supervisor.noteCallFailure();
      expect(t.supervisor.status().state).toBe('failed');
    });
  });

  describe('stopping', () => {
    it('ends the process with a verified kill, clears the record and is not a crash', async () => {
      const t = setup();
      await t.supervisor.ensure(QWEN);
      await t.supervisor.stop();
      expect(t.llama.info.terminated).toEqual([t.llama.runs[0]?.pid]);
      expect(t.records.current).toBeUndefined();
      await flush();
      expect(t.supervisor.status().state).toBe('stopped');
      // three stops in a row never add up to crashes
      for (let index = 0; index < 3; index += 1) {
        await t.supervisor.ensure(QWEN);
        await t.supervisor.stop();
      }
      await t.supervisor.ensure(QWEN);
      expect(t.supervisor.status().state).toBe('ready');
    });

    it('does nothing when nothing runs, and never kills a process whose facts changed (a reused PID)', async () => {
      const t = setup();
      await t.supervisor.stop();
      expect(t.llama.info.terminated).toEqual([]);

      await t.supervisor.ensure(QWEN);
      const [run] = t.llama.runs;
      if (run === undefined) {
        throw new Error('the server did not start');
      }
      // Windows gave the PID to another program: the facts no longer match
      t.llama.info.addForeign({ ...run.facts, startedAt: '2030-01-01T00:00:00.000Z' });
      await t.supervisor.stop();
      expect(t.llama.info.terminated).toEqual([]);
      expect(t.llama.info.alive(run.pid)).toBe(true);
      expect(t.records.current).toBeUndefined();
    });
  });

  describe('reaping at boot', () => {
    it('keeps the record of a process it could not end and starts stuck: the first start retries the kill, never a second server', async () => {
      const t = setup();
      const facts = t.llama.factsOf(3100, EXE);
      t.llama.info.addForeign(facts, 9250);
      await t.records.write({
        pid: 3100,
        facts,
        port: 9250,
        model: QWEN.id,
        startedAt: facts.startedAt,
        logOffset: 0,
      });
      const terminate = t.llama.info.terminate.bind(t.llama.info);
      t.llama.info.terminate = () => Promise.reject(new Error('access denied'));
      await t.supervisor.reap();
      expect(t.records.current).toMatchObject({ pid: 3100 });
      expect(t.errors).toHaveLength(1);
      await expect(t.supervisor.ensure(QWEN)).rejects.toMatchObject({
        details: { reason: 'failed', failure: 'other' },
      });
      expect(t.llama.runs).toHaveLength(0);
      expect(t.records.current).toMatchObject({ pid: 3100 });
      t.llama.info.terminate = terminate;
      await expect(t.supervisor.ensure(QWEN, undefined, { restart: true })).resolves.toBe(9251);
      expect(t.llama.info.terminated).toEqual([3100]);
      expect(t.records.current).toMatchObject({ model: QWEN.id });
    });

    it('asks the launcher to keep the log of a process it could not end within its bound, and of none it ended', async () => {
      const t = setup();
      const facts = t.llama.factsOf(3100, EXE);
      t.llama.info.addForeign(facts, 9250);
      await t.records.write({
        pid: 3100,
        facts,
        port: 9250,
        model: QWEN.id,
        startedAt: facts.startedAt,
        logOffset: 0,
      });
      await t.supervisor.reap();
      expect(t.llama.keptLogs).toEqual([]); // it was ended

      t.llama.info.addForeign(facts, 9250);
      await t.records.write({
        pid: 3100,
        facts,
        port: 9250,
        model: QWEN.id,
        startedAt: facts.startedAt,
        logOffset: 0,
      });
      t.llama.info.terminate = () => Promise.reject(new Error('access denied'));
      await t.supervisor.reap();
      expect(t.llama.keptLogs).toHaveLength(1);
      expect(t.llama.keptLogs[0]?.pid).toBe(3100);
    });

    it('does nothing without a record, and never touches a foreign listener on the range', async () => {
      const t = setup();
      t.llama.info.addForeign(t.llama.factsOf(4000, EXE), 9250);
      await t.supervisor.reap();
      expect(t.llama.info.terminated).toEqual([]);
      expect(t.llama.info.alive(4000)).toBe(true);
    });
  });
});
