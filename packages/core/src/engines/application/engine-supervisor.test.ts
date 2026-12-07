import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  instantSleep,
  makeFakeEngineProbe,
  makeFakeEngineProcess,
  makeFakeProcessInfo,
  makeFixedClock,
  makeMemoryEngineRecords,
} from '../../testing/index.ts';
import { makeEngineSupervisor } from './engine-supervisor.ts';

import type { FakeStartScript } from '../../testing/index.ts';
import type { ProcessFacts, ProcessInfo } from '../../processes/index.ts';
import type { EngineIdentity } from '../domain/engine-identity.ts';
import type { EngineRecord, EngineRecordStore } from './ports.ts';
import type { EngineState, EngineStatus } from '@onart/contracts';

const identity: EngineIdentity = {
  home: 'E:\\MyStudio\\engines\\comfy',
  dataDir: 'E:\\MyStudio\\data',
};

const setup = (
  options: {
    script?: FakeStartScript[];
    exitOnStdinClose?: number | null;
    probe?: { failFirst?: number; never?: boolean };
    record?: EngineRecord;
    readyTimeoutMs?: number;
    startFlags?: readonly string[];
    lastOutput?: string;
  } = {},
) => {
  const info = makeFakeProcessInfo();
  const process = makeFakeEngineProcess({
    info,
    identity,
    ...(options.script === undefined ? {} : { script: options.script }),
    ...(options.exitOnStdinClose === undefined
      ? {}
      : { exitOnStdinClose: options.exitOnStdinClose }),
    ...(options.lastOutput === undefined ? {} : { lastOutput: options.lastOutput }),
  });
  const probe = makeFakeEngineProbe(info, options.probe);
  const records = makeMemoryEngineRecords(options.record);
  // Levers a test flips: the record store or the process table rejects while one is true.
  const fail = { write: false, clear: false, terminate: false };
  const reject = (what: string) => Promise.reject(new Error(`${what} failed (EPERM)`));
  const flaky: Pick<ProcessInfo, 'terminate'> & { store: EngineRecordStore } = {
    terminate: (facts) => (fail.terminate ? reject('terminate') : info.terminate(facts)),
    store: {
      read: () => records.read(),
      write: (record) => (fail.write ? reject('write') : records.write(record)),
      clear: () => (fail.clear ? reject('clear') : records.clear()),
    },
  };
  const clock = makeFixedClock('2026-10-16T10:00:00.000Z');
  const states: EngineStatus[] = [];
  const supervisor = makeEngineSupervisor({
    kind: 'comfy',
    process,
    info: { ...info, terminate: flaky.terminate },
    probe,
    records: flaky.store,
    clock,
    sleep: instantSleep,
    identity,
    firstPort: 9241,
    onState: (status) => states.push(status),
    ...(options.startFlags === undefined ? {} : { startFlags: () => options.startFlags ?? [] }),
    timings: {
      readyTimeoutMs: options.readyTimeoutMs ?? 60_000,
      pollMs: 1,
      stopTimeoutMs: 5,
      killTimeoutMs: 5,
    },
  });
  const trail = (): EngineState[] => states.map((status) => status.state);
  return { info, process, probe, records, clock, states, trail, supervisor, fail };
};

const foreign = (pid: number): ProcessFacts => ({
  pid,
  parentPid: 4,
  exePath: 'C:\\Users\\me\\AppData\\Local\\Programs\\ComfyUI\\python.exe',
  commandLine: 'python.exe main.py --port 9241',
  startedAt: '2026-10-16T08:00:00.000Z',
});

const waitFor = async (check: () => boolean): Promise<void> => {
  for (let tries = 0; tries < 200 && !check(); tries += 1) {
    await instantSleep(0);
  }
  expect(check()).toBe(true);
};

describe('makeEngineSupervisor', () => {
  it('starts on 9241, records both PIDs and reports starting → ready', async () => {
    const { supervisor, records, trail } = setup({ probe: { failFirst: 2 } });

    await expect(supervisor.ensureRunning()).resolves.toEqual({ port: 9241 });

    expect(trail()).toEqual(['starting', 'ready']);
    expect(supervisor.status()).toMatchObject({
      kind: 'comfy',
      state: 'ready',
      pid: 1001,
      port: 9241,
    });
    expect(records.current?.launcher.pid).toBe(1000);
    expect(records.current?.interpreter.pid).toBe(1001);
  });

  it('shares one start between concurrent callers and returns at once when ready', async () => {
    const { supervisor, process } = setup();
    await Promise.all([supervisor.ensureRunning(), supervisor.ensureRunning()]);
    await supervisor.ensureRunning();
    expect(process.runs).toHaveLength(1);
  });

  it('skips a port a foreign process holds and never touches it', async () => {
    const { supervisor, info } = setup();
    info.add(foreign(500), 9241);

    await expect(supervisor.ensureRunning()).resolves.toEqual({ port: 9242 });

    expect(info.terminated).toEqual([]);
    expect(info.processes.has(500)).toBe(true);
  });

  it('fails with ENGINE_UNAVAILABLE when every port is foreign', async () => {
    const { supervisor, info, trail } = setup();
    for (let port = 9241; port <= 9249; port += 1) {
      info.add(foreign(500 + port), port);
    }

    await expect(supervisor.ensureRunning()).rejects.toMatchObject({ code: 'ENGINE_UNAVAILABLE' });
    expect(trail()).toEqual(['starting', 'failed']);
    expect(info.terminated).toEqual([]);
  });

  it('stops a stale engine of ours on the port, and its launcher, then reuses the port', async () => {
    const { supervisor, info } = setup();
    const stale = {
      pid: 700,
      parentPid: 699,
      exePath: `${identity.home}\\python\\python.exe`,
      commandLine: `python.exe E:\\MyStudio\\engines\\comfy\\launch.py --data-dir ${identity.dataDir}`,
      startedAt: '2026-10-15T22:00:00.000Z',
    };
    info.add({
      ...stale,
      pid: 699,
      parentPid: 1,
      exePath: `${identity.home}\\.venv\\Scripts\\python.exe`,
    });
    info.add(stale, 9241);

    await expect(supervisor.ensureRunning()).resolves.toEqual({ port: 9241 });
    expect(info.terminated).toEqual([700, 699]);
  });

  it('ends the processes of a leftover record if they still match, then clears it', async () => {
    const leftover = (pid: number): ProcessFacts => ({
      pid,
      parentPid: 1,
      exePath: `${identity.home}\\python\\python.exe`,
      commandLine: 'x',
      startedAt: '2026-10-15T22:00:00.000Z',
    });
    const record = {
      port: 9245,
      launcher: leftover(800),
      interpreter: leftover(801),
      recordedAt: 'x',
    };
    const { supervisor, info, records } = setup({ record });
    info.add(leftover(801));
    info.add({ ...leftover(800), startedAt: '2026-10-16T09:00:00.000Z' }); // PID reused

    await supervisor.ensureRunning();

    expect(info.terminated).toEqual([801]);
    expect(info.processes.has(800)).toBe(true);
    expect(records.current?.launcher.pid).toBe(1000);
  });

  describe('after the engine home moved (6.6c: a reinstall at the new place)', () => {
    const OLD_HOME = 'D:\\old\\engines\\comfy';
    /** The engine of the old home: its launcher and interpreter, started before the move. */
    const oldEngine = (pid: number): ProcessFacts => ({
      pid,
      parentPid: 1,
      exePath: `${OLD_HOME}\\.venv\\Scripts\\python.exe`,
      commandLine: `python.exe ${OLD_HOME}\\launch.py --data-dir ${identity.dataDir}`,
      startedAt: '2026-10-15T22:00:00.000Z',
    });

    it('ends the old home’s engine by the record, clears it and writes the new home’s own', async () => {
      const record = {
        port: 9241,
        launcher: oldEngine(900),
        interpreter: oldEngine(901),
        recordedAt: 'x',
      };
      const { supervisor, info, records } = setup({ record });
      info.add(oldEngine(900));
      info.add(oldEngine(901), 9241);

      await expect(supervisor.ensureRunning()).resolves.toEqual({ port: 9241 });

      expect(info.terminated).toEqual([901, 900]);
      // the record now names the new engine, whose files lie under the new home
      expect(records.current?.launcher.pid).toBe(1000);
      expect(records.current?.interpreter.exePath).not.toContain(OLD_HOME);
    });

    it('leaves a running engine of the old home alone when no record names it, and takes the next port', async () => {
      const { supervisor, info } = setup();
      info.add(oldEngine(902), 9241);

      await expect(supervisor.ensureRunning()).resolves.toEqual({ port: 9242 });

      expect(info.terminated).toEqual([]);
      expect(info.processes.has(902)).toBe(true);
    });
  });

  it('stops by closing stdin: exit 15, record cleared, no kill', async () => {
    const { supervisor, process, records, info, trail } = setup();
    await supervisor.ensureRunning();

    await supervisor.stop();

    expect(process.runs[0]?.stdinClosed).toBe(true);
    expect(info.terminated).toEqual([]);
    expect(records.current).toBeUndefined();
    expect(trail()).toEqual(['starting', 'ready', 'stopping', 'stopped']);
    expect(supervisor.status()).toEqual({ kind: 'comfy', state: 'stopped', model: null });
  });

  it('kills its own verified processes when stdin closing does not end them', async () => {
    const { supervisor, info, states } = setup({ exitOnStdinClose: null });
    await supervisor.ensureRunning();

    await supervisor.stop();

    expect(info.terminated).toEqual([1001]);
    expect(states.at(-1)?.state).toBe('stopped');
    expect(states.at(-1)?.message).toMatch(/killed/);
  });

  it('treats exit 2 before the launch line as a refusal, without a restart', async () => {
    const { supervisor, process, trail } = setup({
      script: [{ exit: 2, reason: 'port reserved' }],
    });

    const error: unknown = await supervisor.ensureRunning().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
      details: { exitCode: 2, refused: true },
    });
    expect((error as AppError).message).toMatch(/refused to start: port reserved/);
    expect(trail()).toEqual(['starting', 'failed']);
    expect(process.runs).toHaveLength(0);
  });

  it('names the extra flags and the engine’s last line when it exits after the launch line', async () => {
    const line = 'main.py: error: argument --lowvram: not allowed with argument --cpu';
    const { supervisor, process, trail } = setup({
      probe: { never: true },
      startFlags: ['--lowvram'],
      lastOutput: line,
    });

    const failing = supervisor.ensureRunning().catch((caught: unknown) => caught);
    for (let hop = 0; hop < 200 && process.runs.length === 0; hop += 1) {
      await Promise.resolve();
    }
    process.runs[0]?.exit(2);
    const error = await failing;

    expect(error).toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
      details: { exitCode: 2, reason: 'engine-flags', flags: ['--lowvram'] },
    });
    expect((error as AppError).message).toContain(line);
    expect((error as AppError).message).toContain('--lowvram');
    expect(trail()).toEqual(['starting', 'failed']);
  });

  it('kills the engine and fails when it never answers', async () => {
    const { supervisor, process, trail } = setup({ probe: { never: true }, readyTimeoutMs: 0 });

    await expect(supervisor.ensureRunning()).rejects.toThrow(/did not answer/);

    expect(process.runs[0]?.stdinClosed).toBe(true);
    expect(trail()).toEqual(['starting', 'failed']);
    expect(supervisor.status()).not.toHaveProperty('pid');
  });

  it('restarts after a crash and gives up after three in the window', async () => {
    const { supervisor, process, trail, records } = setup();
    await supervisor.ensureRunning();

    for (let crash = 0; crash < 3; crash += 1) {
      process.runs.at(-1)?.exit(1);
      await waitFor(
        () => supervisor.status().state === 'ready' && process.runs.length === crash + 2,
      );
    }
    process.runs.at(-1)?.exit(3221225477);
    await waitFor(() => supervisor.status().state === 'failed');

    expect(process.runs).toHaveLength(4);
    expect(trail().slice(0, 4)).toEqual(['starting', 'ready', 'failed', 'starting']);
    expect(supervisor.status().message).toMatch(/giving up/);
    expect(records.current).toBeUndefined();
  });

  it('does not restart after a crash once stop was asked', async () => {
    const { supervisor, process } = setup();
    await supervisor.ensureRunning();
    await supervisor.stop();
    process.runs[0]?.exit(1);
    await instantSleep(0);
    expect(process.runs).toHaveLength(1);
    expect(supervisor.status().state).toBe('stopped');
  });

  it('cancels a start in progress when stopped, and ends what it started', async () => {
    const { supervisor, process, trail } = setup({ probe: { failFirst: 1000 } });
    const starting = supervisor.ensureRunning().catch((caught: unknown) => caught);
    await waitFor(() => process.runs.length === 1);

    await supervisor.stop();

    await expect(starting).resolves.toMatchObject({ code: 'CANCELLED' });
    expect(process.runs[0]?.stdinClosed).toBe(true);
    expect(trail()).toEqual(['starting', 'stopping', 'stopped']);
  });

  it('restart stops and starts again', async () => {
    const { supervisor, process } = setup();
    await supervisor.ensureRunning();
    await expect(supervisor.restart()).resolves.toEqual({ port: 9241 });
    expect(process.runs).toHaveLength(2);
    expect(process.runs[0]?.stdinClosed).toBe(true);
  });

  describe('when the record store or the process table fails', () => {
    it('a stop whose record clear rejects still ends in stopped, with a note, and can start again', async () => {
      const { supervisor, fail, trail, process } = setup();
      await supervisor.ensureRunning();
      fail.clear = true;

      await expect(supervisor.stop()).resolves.toBeUndefined();

      expect(supervisor.status().state).toBe('stopped');
      expect(supervisor.status().message).toMatch(/could not be cleared: clear failed/);
      fail.clear = false;
      await expect(supervisor.ensureRunning()).resolves.toEqual({ port: 9241 });
      expect(process.runs).toHaveLength(2);
      expect(trail()).toEqual(['starting', 'ready', 'stopping', 'stopped', 'starting', 'ready']);
    });

    it('a stop whose kill rejects ends in stopped, keeps the record, and the next start reaps it', async () => {
      const { supervisor, fail, records, info } = setup({ exitOnStdinClose: null });
      await supervisor.ensureRunning();
      fail.terminate = true;

      await supervisor.stop();

      expect(supervisor.status().state).toBe('stopped');
      expect(supervisor.status().message).toMatch(/kill failed: terminate failed/);
      expect(supervisor.status().message).toMatch(/record is kept/);
      expect(records.current?.interpreter.pid).toBe(1001);
      fail.terminate = false;
      await expect(supervisor.ensureRunning()).resolves.toEqual({ port: 9241 });
      expect(info.terminated).toContain(1001);
    });

    it('a start whose record write rejects reaches failed, ends the engine, and can start again', async () => {
      const { supervisor, fail, process, trail } = setup();
      fail.write = true;

      await expect(supervisor.ensureRunning()).rejects.toThrow(/write failed/);

      expect(trail()).toEqual(['starting', 'failed']);
      expect(process.runs[0]?.stdinClosed).toBe(true);
      expect(supervisor.status()).not.toHaveProperty('pid');
      fail.write = false;
      await expect(supervisor.ensureRunning()).resolves.toEqual({ port: 9241 });
    });

    it('a failed start whose clear and kill reject still reaches failed with every reason', async () => {
      const { supervisor, fail, trail } = setup({
        probe: { never: true },
        readyTimeoutMs: 0,
        exitOnStdinClose: null,
      });
      fail.clear = true;
      fail.terminate = true;

      await expect(supervisor.ensureRunning()).rejects.toThrow(/did not answer/);

      expect(trail()).toEqual(['starting', 'failed']);
      expect(supervisor.status().message).toMatch(/did not answer.*kill failed: terminate failed/);
      fail.clear = false;
      fail.terminate = false;
      await expect(supervisor.ensureRunning()).rejects.toThrow(/did not answer/);
    });

    it('a crash whose record clear rejects is still reported, with the reason', async () => {
      const { supervisor, process, fail } = setup();
      await supervisor.ensureRunning();
      fail.clear = true;

      process.runs[0]?.exit(2);
      await waitFor(() => supervisor.status().state === 'failed');

      expect(supervisor.status().message).toMatch(/code 2 \(its record could not be cleared/);
      expect(supervisor.status().message).toMatch(/refused, not restarting/);
      fail.clear = false;
      await expect(supervisor.ensureRunning()).resolves.toEqual({ port: 9241 });
    });

    it('a stop begun while a crash clears its record owns the state', async () => {
      const { supervisor, process, fail, trail } = setup();
      await supervisor.ensureRunning();
      fail.clear = true;

      process.runs[0]?.exit(1);
      await supervisor.stop();

      expect(supervisor.status().state).toBe('stopped');
      expect(trail().at(-1)).toBe('stopped');
    });
  });
});
