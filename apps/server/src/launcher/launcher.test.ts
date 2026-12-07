import { describe, expect, it } from 'vitest';

import {
  EXE,
  OTHER_KEY,
  OWN_KEY,
  PORT,
  T0,
  T0_MS,
  factsOf,
  world,
} from '../testing/launcher-world.ts';
import { isRecordedProcess, makeLauncher } from './launcher.ts';

import type { Launcher } from './launcher.ts';
import type { StudioRecord } from './ports.ts';

describe('studio up', () => {
  it('starts the server, waits for /health, records its real facts and opens the browser', async () => {
    const w = world();
    const up = await w.launcher.up({ open: true });
    expect(up).toMatchObject({ state: 'running', action: 'started', pid: 5001, managed: true });
    expect(w.state.record).toEqual({ pid: 5001, startedAt: T0, exePath: EXE, port: PORT });
    expect(w.opened).toEqual(['http://127.0.0.1:9240']);
  });

  it('a second up starts nothing and only opens the tab', async () => {
    const w = world();
    await w.launcher.up({ open: true });
    const again = await w.launcher.up({ open: true });
    expect(again).toMatchObject({ action: 'already-running', pid: 5001, managed: true });
    expect(w.state.spawned).toBe(1);
    expect(w.opened).toHaveLength(2);
  });

  it('reuses an Onart server it did not start, unmanaged, and opens nothing without --open', async () => {
    const w = world();
    w.state.probe = { kind: 'ours', health: { ok: true, version: '0.0.0', build: 'dev', pid: 77 } };
    const up = await w.launcher.up({ open: false });
    expect(up).toMatchObject({ action: 'already-running', pid: 77, managed: false, opened: false });
    expect(w.state.spawned).toBe(0);
    expect(w.opened).toEqual([]);
  });

  it('drops a stale PID file whose PID now belongs to another process', async () => {
    const w = world();
    w.table.set(4000, factsOf(4000, 'C:\\Windows\\notepad.exe', T0));
    w.state.record = { pid: 4000, startedAt: T0, exePath: EXE, port: PORT };
    const up = await w.launcher.up({ open: false });
    expect(up).toMatchObject({ action: 'started', pid: 5001 });
    expect(w.killed).toEqual([]);
  });

  it('stops its own child that never answers within 60 s', async () => {
    const w = world();
    w.state.spawnBehaviour = 'hangs';
    await expect(w.launcher.up({ open: false })).rejects.toThrow(
      /did not answer \/health within 60 s/,
    );
    expect(w.killed).toEqual([5001]);
    expect(w.state.record).toBeUndefined();
  });
});

describe('studio up during a start', () => {
  it('writes the PID file right after the spawn, before the server answers', async () => {
    const w = world();
    w.state.spawnBehaviour = 'slow';
    let seen: StudioRecord | undefined;
    const launcher = makeLauncher({
      ...w.deps,
      probe: {
        ...w.deps.probe,
        health: () => {
          if (w.state.spawned > 0) seen ??= w.state.record; // the first poll after the spawn
          return w.deps.probe.health();
        },
      },
    });
    await launcher.up({ open: false });
    expect(seen).toEqual({ pid: 5001, startedAt: T0, exePath: EXE, port: PORT });
  });

  it('a second click while the server is starting waits for /health instead of a CONFLICT', async () => {
    const w = world();
    w.state.spawnBehaviour = 'slow';
    let second: ReturnType<Launcher['up']> | undefined;
    // The first up is polling /health (the server answers 503 "starting"): click again.
    const launcher: Launcher = makeLauncher({
      ...w.deps,
      sleep: (ms) => {
        second ??= launcher.up({ open: false });
        return w.deps.sleep(ms);
      },
    });

    const started = await launcher.up({ open: false });
    const joined = await second;

    expect(started).toMatchObject({ action: 'started', pid: 5001 });
    expect(joined).toMatchObject({ action: 'already-running', pid: 5001, managed: true });
    expect(w.state.spawned).toBe(1);
    expect(w.killed).toEqual([]);
  });

  it('refuses a 503 "starting" that does not come from the recorded process', async () => {
    const w = world();
    w.state.probe = { kind: 'starting' };
    w.state.portOwner = { pid: 900, facts: factsOf(900, 'C:\\Other\\app.exe', T0) };
    await expect(w.launcher.up({ open: false })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(w.state.spawned).toBe(0);
  });
});

describe('studio down', () => {
  it('kills nothing while an anonymous session lives, and stops it with force', async () => {
    const w = world();
    await w.launcher.up({ open: false });
    w.state.sessionLives = true;

    await expect(w.launcher.down()).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'anonymous' },
    });
    expect(w.killed).toEqual([]);
    expect(w.state.record).toMatchObject({ pid: 5001 });

    expect(await w.launcher.down({ force: true })).toEqual({
      state: 'stopped',
      action: 'stopped',
      pid: 5001,
    });
  });

  it('asks for system.shutdown, waits, and removes the PID file', async () => {
    const w = world();
    await w.launcher.up({ open: false });
    expect(await w.launcher.down()).toEqual({ state: 'stopped', action: 'stopped', pid: 5001 });
    expect(w.killed).toEqual([]);
    expect(w.state.record).toBeUndefined();
    expect(w.table.size).toBe(0);
  });

  it('kills the recorded PID after the grace period, only after re-checking exe and start time', async () => {
    const w = world();
    await w.launcher.up({ open: false });
    w.state.shutdownWorks = false;
    expect(await w.launcher.down()).toEqual({ state: 'stopped', action: 'killed', pid: 5001 });
    expect(w.killed).toEqual([5001]);
    expect(w.state.record).toBeUndefined();
  });

  it('also ends the llama-server llm.json records, after checking its facts, when it kills the studio', async () => {
    const w = world();
    await w.launcher.up({ open: false });
    const llama = w.startProcess(6001);
    w.state.llmRecord = {
      pid: 6001,
      facts: llama,
      port: 9250,
      model: 'q.gguf',
      startedAt: T0,
      logOffset: 0,
    };
    w.state.shutdownWorks = false;
    await w.launcher.down();
    expect(w.killed).toEqual([6001, 5001]);
    expect(w.state.llmRecord).toBeUndefined();
  });

  it('clears an llm.json whose process is gone or was replaced, and kills nothing for it', async () => {
    const w = world();
    await w.launcher.up({ open: false });
    const reused = w.startProcess(6002);
    w.state.llmRecord = {
      pid: 6002,
      facts: { ...reused, startedAt: '2026-10-15T08:00:00.000Z' },
      port: 9250,
      model: 'q.gguf',
      startedAt: T0,
      logOffset: 0,
    };
    w.state.shutdownWorks = false;
    await w.launcher.down();
    expect(w.killed).toEqual([5001]);
    expect(w.state.llmRecord).toBeUndefined();
  });

  it('a graceful stop leaves llm.json to the studio, which ends its own server', async () => {
    const w = world();
    await w.launcher.up({ open: false });
    const llama = w.startProcess(6003);
    w.state.llmRecord = {
      pid: 6003,
      facts: llama,
      port: 9250,
      model: 'q.gguf',
      startedAt: T0,
      logOffset: 0,
    };
    await w.launcher.down();
    expect(w.killed).toEqual([]);
    expect(w.state.llmRecord).toBeDefined();
  });

  it('never kills a hung server the PID file does not record', async () => {
    const w = world();
    w.startProcess(77);
    w.state.probe = {
      kind: 'ours',
      health: { ok: true, version: '0.0.0', build: 'dev', dataKey: OWN_KEY, pid: 77 },
    };
    w.state.shutdownWorks = false;
    await expect(w.launcher.down()).rejects.toThrow(/not killed/);
    expect(w.killed).toEqual([]);
  });

  it('leaves a studio of another data folder running and refuses as up does', async () => {
    const w = world();
    w.startProcess(77);
    w.state.probe = {
      kind: 'ours',
      health: { ok: true, version: '0.0.0', build: 'dev', dataKey: OTHER_KEY, pid: 77 },
    };
    await expect(w.launcher.down({ force: true })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'other-copy', port: PORT, pid: 77 },
    });
    expect(w.state.probe.kind).toBe('ours');
    expect(w.killed).toEqual([]);
  });

  it('leaves a keyless studio running unless it is the process this folder records', async () => {
    const w = world();
    w.startProcess(77);
    w.state.probe = { kind: 'ours', health: { ok: true, version: '0.0.0', build: 'dev', pid: 77 } };
    w.state.record = { pid: 4000, startedAt: T0, exePath: EXE, port: PORT };
    await expect(w.launcher.down({ force: true })).rejects.toMatchObject({
      details: { reason: 'other-copy', pid: 77 },
    });
    expect(w.state.probe.kind).toBe('ours');

    w.state.record = { pid: 77, startedAt: T0, exePath: EXE, port: PORT };
    expect(await w.launcher.down({ force: true })).toMatchObject({ action: 'stopped', pid: 77 });
    expect(w.state.probe.kind).toBe('none');
  });

  it('never kills a reused PID: same number, other start time', async () => {
    const w = world();
    w.state.record = { pid: 4000, startedAt: '2026-10-15T08:00:00.000Z', exePath: EXE, port: PORT };
    w.startProcess(4000);
    const down = await w.launcher.down();
    expect(down.action).toBe('not-running');
    expect(w.killed).toEqual([]);
    expect(w.state.record).toBeUndefined();
  });

  it('is a no-op when nothing runs', async () => {
    const w = world();
    expect(await w.launcher.down()).toEqual({ state: 'stopped', action: 'not-running', pid: null });
  });
});

describe('another copy of Onart on the port', () => {
  const otherCopy = (pid: number) =>
    ({
      kind: 'ours',
      health: { ok: true, version: '0.0.0', build: 'dev', dataKey: OTHER_KEY, pid },
    }) as const;

  it('refuses a studio whose data-folder key differs, joins its own', async () => {
    const w = world();
    w.startProcess(77);
    w.state.probe = otherCopy(77);
    await expect(w.launcher.up({ open: true })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'other-copy', pid: 77 },
    });
    expect(w.state.spawned).toBe(0);
    expect(w.opened).toEqual([]);
    expect(w.killed).toEqual([]);

    w.state.probe = {
      kind: 'ours',
      health: { ok: true, version: '0.0.0', build: 'dev', dataKey: OWN_KEY, pid: 78 },
    };
    expect(await w.launcher.up({ open: false })).toMatchObject({
      action: 'already-running',
      pid: 78,
    });
  });

  it('refuses it too when the answer comes while the start lock is waited for', async () => {
    const w = world();
    w.state.lockHeld = true;
    w.state.tick = (nowMs) => {
      if (nowMs >= T0_MS + 2000) {
        w.state.probe = otherCopy(88);
        w.state.lockHeld = false;
      }
    };
    await expect(w.launcher.up({ open: false })).rejects.toMatchObject({
      details: { reason: 'other-copy' },
    });
    expect(w.state.spawned).toBe(0);
  });

  it('stops it only by its own non-forced shutdown, which a busy studio refuses; an idle one is never killed', async () => {
    const w = world();
    w.startProcess(77);
    w.state.probe = otherCopy(77);
    w.state.studioWorks = true;
    await expect(w.launcher.down({ reason: 'other-copy' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'busy' },
    });
    expect(w.state.probe.kind).toBe('ours');

    w.state.studioWorks = false;
    expect(await w.launcher.down({ reason: 'other-copy' })).toMatchObject({ action: 'stopped' });
    expect(w.killed).toEqual([]);
    expect(await w.launcher.up({ open: false })).toMatchObject({ action: 'started' });
  });
});

describe('studio status', () => {
  it('reports running with pid, port and uptime, then stopped', async () => {
    const w = world();
    await w.launcher.up({ open: false });
    await w.deps.sleep(5000);
    expect(await w.launcher.status()).toMatchObject({
      state: 'running',
      pid: 5001,
      port: PORT,
      startedAt: T0,
      managed: true,
    });
    expect((await w.launcher.status()).uptimeMs).toBeGreaterThanOrEqual(5000);
    await w.launcher.down();
    expect(await w.launcher.status()).toMatchObject({ state: 'stopped', pid: null });
  });
});

describe('isRecordedProcess', () => {
  const record: StudioRecord = { pid: 1, startedAt: T0, exePath: EXE, port: PORT };
  it('matches pid, exe path (any case) and start time', () => {
    expect(isRecordedProcess(record, factsOf(1, EXE.toUpperCase(), T0))).toBe(true);
    expect(isRecordedProcess(record, factsOf(1, null, T0))).toBe(false);
    expect(isRecordedProcess(record, factsOf(1, EXE, '2026-10-16T10:00:00.001Z'))).toBe(false);
    expect(isRecordedProcess(record, undefined)).toBe(false);
  });
});
