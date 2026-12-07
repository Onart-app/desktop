import { describe, expect, it } from 'vitest';

import {
  failedWith,
  flush,
  GEMMA,
  makeSupervisorWorld,
  QWEN,
  SUPERVISOR_EXE as EXE,
  SUPERVISOR_LOG as LOG,
  SUPERVISOR_PORTS as PORTS,
} from '../testing/index.ts';
import { targetKey } from './llm-target.ts';

describe('the llama-server supervisor', () => {
  const setup = makeSupervisorWorld;

  describe('starting', () => {
    it('spawns nothing until asked, then starts the target and resolves at /health 200', async () => {
      const t = setup();
      expect(t.supervisor.status()).toMatchObject({ state: 'stopped' });
      expect(t.llama.runs).toHaveLength(0);

      const port = await t.supervisor.ensure(QWEN);
      expect(port).toBe(9250);
      const [run] = t.llama.runs;
      expect(run?.launch.exe).toBe(EXE);
      expect(run?.launch.logFile).toBe(LOG);
      expect(run?.launch.args).toEqual(
        expect.arrayContaining([
          '-m',
          QWEN.modelPath,
          '--mmproj',
          QWEN.projectorPath,
          '--alias',
          'onart-llm',
          '--jinja',
          '--port',
          '9250',
          '-c',
          '8192',
          '-ngl',
          'all',
        ]),
      );
      expect(t.supervisor.status()).toMatchObject({
        state: 'ready',
        model: QWEN.id,
        device: 'gpu',
        port: 9250,
      });
    });

    it('records the process in llm.json with its facts and the log offset of this run', async () => {
      const t = setup();
      t.llama.writeLog('older run\n');
      await t.supervisor.ensure(QWEN);
      const [run] = t.llama.runs;
      expect(t.records.current).toMatchObject({
        pid: run?.pid,
        facts: run?.facts,
        port: 9250,
        model: QWEN.id,
        logOffset: 'older run\n'.length,
      });
    });

    it('does not start again for the same target, and shares one start between concurrent callers', async () => {
      const t = setup();
      const [a, b] = await Promise.all([t.supervisor.ensure(QWEN), t.supervisor.ensure(QWEN)]);
      expect([a, b]).toEqual([9250, 9250]);
      expect(await t.supervisor.ensure(QWEN)).toBe(9250);
      expect(t.llama.runs).toHaveLength(1);
    });

    it('restarts for a different model, ending the old process with a verified kill', async () => {
      const t = setup();
      await t.supervisor.ensure(QWEN);
      const first = t.llama.runs[0];
      const port = await t.supervisor.ensure(GEMMA);
      expect(t.llama.info.terminated).toEqual([first?.pid]);
      expect(first?.exited).toBe(true);
      expect(t.llama.runs).toHaveLength(2);
      expect(t.llama.runs[1]?.launch.args).toEqual(
        expect.arrayContaining(['-m', GEMMA.modelPath, '--fit', 'on']),
      );
      expect(t.llama.runs[1]?.launch.args).not.toContain('--mmproj');
      expect(port).toBe(9250);
      expect(t.records.current?.model).toBe(GEMMA.id);
      // the old process's exit is no crash
      await flush();
      expect(t.supervisor.status().state).toBe('ready');
    });

    it('restarts for a different context or device, and when asked to', async () => {
      const t = setup();
      await t.supervisor.ensure(QWEN);
      await t.supervisor.ensure({ ...QWEN, context: 16_384 });
      await t.supervisor.ensure({ ...QWEN, context: 16_384, device: 'cpu' });
      expect(t.llama.runs).toHaveLength(3);
      expect(t.llama.runs[2]?.launch.args).toEqual(
        expect.arrayContaining(['-ngl', '0', '--no-mmproj-offload', '--device', 'none']),
      );
      await t.supervisor.ensure({ ...QWEN, context: 16_384, device: 'cpu' }, undefined, {
        restart: true,
      });
      expect(t.llama.runs).toHaveLength(4);
    });

    it('keys a target by files, context and device only', () => {
      expect(targetKey(QWEN)).toBe(targetKey({ ...QWEN, id: 'other', fit: 'none', loadBytes: 1 }));
      expect(targetKey(QWEN)).not.toBe(targetKey({ ...QWEN, projectorPath: undefined }));
    });

    it('waits for a model that is still loading, polling health every 250 ms', async () => {
      const t = setup();
      t.llama.scripts.push({ loadingPolls: 4 });
      const before = t.time.nowMs();
      await t.supervisor.ensure(QWEN);
      expect(t.llama.polled).toHaveLength(5);
      expect(t.time.nowMs() - before).toBe(4 * 250);
    });
  });

  describe('ports', () => {
    it('skips a port something else listens on and never ends that process', async () => {
      const t = setup();
      t.llama.info.addForeign(t.llama.factsOf(4242, 'C:\\other\\llama-server.exe'), 9250);
      expect(await t.supervisor.ensure(QWEN)).toBe(9251);
      expect(t.llama.info.terminated).toEqual([]);
      expect(t.llama.info.alive(4242)).toBe(true);
    });

    it('fails with ports-busy when every port is taken, spawning nothing', async () => {
      const t = setup();
      PORTS.forEach((port, index) => {
        t.llama.info.addForeign(t.llama.factsOf(5000 + index, 'x.exe'), port);
      });
      await expect(t.supervisor.ensure(QWEN)).rejects.toMatchObject(failedWith('ports-busy'));
      expect(t.llama.runs).toHaveLength(0);
      expect(t.supervisor.status()).toMatchObject({ state: 'failed', reason: 'ports-busy' });
    });
  });

  describe('a start that fails', () => {
    it('reads the failure words from this run of the log only, ends the child and goes failed', async () => {
      const t = setup();
      // an older run's out-of-memory must not be blamed on this one
      t.llama.writeLog('cudaMalloc failed: out of memory\n');
      t.llama.scripts.push({
        exit: { code: 1 },
        log: "main: error: unknown model architecture: 'x'\n",
      });
      await expect(t.supervisor.ensure(QWEN)).rejects.toMatchObject(
        failedWith('unknown-architecture'),
      );
      expect(t.supervisor.status()).toMatchObject({
        state: 'failed',
        reason: 'unknown-architecture',
        since: expect.any(String) as unknown,
      });
      expect(t.records.current).toBeUndefined();
    });

    it('goes failed, never ready, when the process dies between its health answer and the ready record', async () => {
      let readings = 0;
      const t = setup({
        freeMb: () => {
          readings += 1;
          if (readings === 2) {
            t.llama.runs[0]?.crash(1); // the reading after /health 200, while the state is still starting
          }
          return Promise.resolve(20_000);
        },
      });
      await expect(t.supervisor.ensure(QWEN)).rejects.toMatchObject(failedWith('other'));
      expect(t.supervisor.status()).toMatchObject({ state: 'failed', reason: 'other' });
    });

    it('says other when the log names nothing', async () => {
      const t = setup();
      t.llama.writeLog('cudaMalloc failed: out of memory\n');
      t.llama.scripts.push({ exit: { code: 3 } });
      await expect(t.supervisor.ensure(QWEN)).rejects.toMatchObject(failedWith('other'));
    });

    it('says timeout when the model never finishes loading, and kills the process', async () => {
      const t = setup();
      t.llama.scripts.push({ neverReady: true });
      const before = t.time.nowMs();
      await expect(t.supervisor.ensure(QWEN)).rejects.toMatchObject(failedWith('timeout'));
      // 30 s plus 10 s per GiB of 4.2 GB (3.9 GiB), then the fake's sleep spends the 5 s the kill may wait
      expect(t.time.nowMs() - before).toBeGreaterThanOrEqual(30_000 + 39_000);
      expect(t.time.nowMs() - before).toBeLessThan(30_000 + 40_000 + 250 + 5000);
      expect(t.llama.runs[0]?.exited).toBe(true);
      expect(t.llama.info.terminated).toEqual([t.llama.runs[0]?.pid]);
      expect(t.records.current).toBeUndefined();
    });

    it('does not start another server beside a process it could not end, and starts once that one is gone', async () => {
      const t = setup();
      await t.supervisor.ensure(QWEN);
      const wedged = t.llama.runs[0];
      const terminate = t.llama.info.terminate.bind(t.llama.info);
      t.llama.info.terminate = () => Promise.reject(new Error('access denied'));
      await expect(t.supervisor.ensure(GEMMA)).rejects.toMatchObject(failedWith('other'));
      expect(t.llama.runs).toHaveLength(1);
      expect(t.records.current).toMatchObject({ pid: wedged?.pid, model: QWEN.id });
      t.llama.info.terminate = terminate;
      await expect(t.supervisor.ensure(GEMMA, undefined, { restart: true })).resolves.toBe(9250);
      expect(t.llama.info.terminated).toEqual([wedged?.pid]);
      expect(t.records.current).toMatchObject({ model: GEMMA.id });
    });

    it('prefers the log’s words to a timeout', async () => {
      const t = setup();
      t.llama.scripts.push({ neverReady: true, log: 'ggml: cudaMalloc failed: out of memory\n' });
      await expect(t.supervisor.ensure(QWEN)).rejects.toMatchObject(failedWith('out-of-memory'));
    });

    it('says other when the process cannot be spawned', async () => {
      const t = setup();
      t.llama.scripts.push({ spawnError: 'spawn EACCES' });
      await expect(t.supervisor.ensure(QWEN)).rejects.toMatchObject(failedWith('other'));
      expect(t.errors).toHaveLength(1);
      expect(t.records.current).toBeUndefined();
    });

    it('stays failed for the same target: no retry, no second spawn, the same reason', async () => {
      const t = setup();
      t.llama.scripts.push({ exit: { code: 1 }, log: 'failed to load model\n' });
      await expect(t.supervisor.ensure(QWEN)).rejects.toMatchObject(failedWith('broken-file'));
      expect(t.supervisor.failedFor(QWEN)).toBe(true);
      expect(t.supervisor.failedFor(GEMMA)).toBe(false);
      await expect(t.supervisor.ensure(QWEN)).rejects.toMatchObject(failedWith('broken-file'));
      expect(t.llama.runs).toHaveLength(1);
    });

    it('leaves failed for a different target, for a restart and for an explicit reset', async () => {
      const t = setup();
      t.llama.scripts.push({ exit: { code: 1 }, log: 'failed to load model\n' });
      await expect(t.supervisor.ensure(QWEN)).rejects.toBeDefined();
      await expect(t.supervisor.ensure(GEMMA)).resolves.toBe(9250);
      expect(t.supervisor.status().state).toBe('ready');

      t.llama.scripts.push({ exit: { code: 1 }, log: 'failed to load model\n' });
      await expect(t.supervisor.ensure(QWEN)).rejects.toBeDefined();
      await expect(t.supervisor.ensure(QWEN, undefined, { restart: true })).resolves.toBe(9250);

      t.llama.scripts.push({ exit: { code: 1 }, log: 'failed to load model\n' });
      await expect(t.supervisor.ensure(GEMMA)).rejects.toBeDefined();
      t.supervisor.clearFailure();
      expect(t.supervisor.status()).toMatchObject({ state: 'stopped' });
      expect(t.supervisor.status().reason).toBeUndefined();
      await expect(t.supervisor.ensure(GEMMA)).resolves.toBe(9250);
    });

    it('starts a model that ran out of memory with -ngl all again with --fit on', async () => {
      const t = setup();
      t.llama.scripts.push({ exit: { code: 1 }, log: 'cudaMalloc failed: out of memory\n' });
      await expect(t.supervisor.ensure(QWEN)).rejects.toMatchObject(failedWith('out-of-memory'));
      expect(t.llama.runs[0]?.launch.args).toEqual(expect.arrayContaining(['-ngl', 'all']));
      await t.supervisor.ensure(QWEN, undefined, { restart: true });
      const args = t.llama.runs[1]?.launch.args ?? [];
      expect(args).toEqual(expect.arrayContaining(['--fit', 'on']));
      expect(args).not.toContain('-ngl');
    });
  });

  describe('cancelling a start', () => {
    it('ends the half-started child with a verified kill, leaves no failure and no record', async () => {
      const t = setup();
      t.llama.scripts.push({ neverReady: true });
      const controller = new AbortController();
      const starting = t.supervisor.ensure(QWEN, controller.signal);
      const refused = expect(starting).rejects.toMatchObject({ code: 'CANCELLED' });
      await flush();
      expect(t.supervisor.status().state).toBe('starting');
      controller.abort();
      await refused;
      expect(t.llama.runs[0]?.exited).toBe(true);
      expect(t.llama.info.terminated).toEqual([t.llama.runs[0]?.pid]);
      expect(t.supervisor.status()).toMatchObject({ state: 'stopped' });
      expect(t.supervisor.status().reason).toBeUndefined();
      expect(t.records.current).toBeUndefined();
      // a cancelled start is no failure: the next call starts afresh
      await expect(t.supervisor.ensure(QWEN)).resolves.toBe(9250);
    });

    it('spawns nothing when the signal is already aborted', async () => {
      const t = setup();
      await expect(t.supervisor.ensure(QWEN, AbortSignal.abort())).rejects.toMatchObject({
        code: 'CANCELLED',
      });
      expect(t.llama.runs).toHaveLength(0);
      expect(t.supervisor.status().state).toBe('stopped');
    });
  });

  it('tells its owner each time the state, port or model changes', async () => {
    const t = setup();
    await t.supervisor.ensure(QWEN);
    expect(t.changes.count).toBeGreaterThanOrEqual(3);
  });
});
