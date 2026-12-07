import { describe, expect, it } from 'vitest';

import { SERVER_EXIT_CODES } from '../server-exit.ts';
import { makeLauncher } from './launcher.ts';
import { EXE, PORT, T0, T0_MS, factsOf, world } from '../testing/launcher-world.ts';

describe('studio up: why it fails (the shell picks its window by the reason)', () => {
  it('names a foreign HTTP answer, with the status', async () => {
    const w = world();
    w.state.probe = { kind: 'foreign', status: 404 };
    await expect(w.launcher.up({ open: true })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'port-answers', port: PORT, status: 404 },
    });
    expect(w.state.spawned).toBe(0);
    expect(w.opened).toEqual([]);
  });

  it('names the holder of the port with its exe and PID', async () => {
    const w = world();
    w.state.portOwner = { pid: 900, facts: factsOf(900, 'C:\\Other\\app.exe', T0) };
    await expect(w.launcher.up({ open: true })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'port-held', port: PORT, pid: 900, exePath: 'C:\\Other\\app.exe' },
    });
    expect(w.state.spawned).toBe(0);
    expect(w.opened).toEqual([]);
  });

  it('names a database written by a newer version (the server exits with its own code)', async () => {
    const w = world();
    w.state.spawnBehaviour = 'exits';
    w.state.exitCode = SERVER_EXIT_CODES.databaseNewer;
    await expect(w.launcher.up({ open: false })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: {
        reason: 'database-newer',
        exitCode: SERVER_EXIT_CODES.databaseNewer,
        log: 'E:\\data\\logs\\server-console.log',
      },
    });
    expect(w.state.record).toBeUndefined();
  });

  it('names the first start of an update that could not migrate (the server exits with its own code)', async () => {
    const w = world();
    w.state.spawnBehaviour = 'exits';
    w.state.exitCode = SERVER_EXIT_CODES.migrationFailed;
    await expect(w.launcher.up({ open: false })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'migration-failed', exitCode: SERVER_EXIT_CODES.migrationFailed },
    });
  });

  it('names the exit of a server that was caught dying, with no exe path yet (a loaded machine)', async () => {
    const w = world();
    w.state.spawnBehaviour = 'exits';
    w.state.exitCode = SERVER_EXIT_CODES.databaseNewer;
    // Windows lists the PID, but the process is already ending: no path to record.
    const dying = makeLauncher({
      ...w.deps,
      processes: {
        ...w.deps.processes,
        describe: (pid) => Promise.resolve(factsOf(pid, null, T0)),
      },
    });
    await expect(dying.up({ open: false })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'database-newer', exitCode: SERVER_EXIT_CODES.databaseNewer },
    });
    expect(w.state.record).toBeUndefined();
    expect([w.state.locksTaken, w.state.locksReleased]).toEqual([1, 1]);
  });

  it('stops a hung server whose exe path showed only on the second look', async () => {
    const w = world();
    w.state.spawnBehaviour = 'hangs';
    let looks = 0;
    const late = makeLauncher({
      ...w.deps,
      processes: {
        ...w.deps.processes,
        describe: (pid) => {
          looks += 1;
          return looks === 1
            ? Promise.resolve(factsOf(pid, null, T0))
            : w.deps.processes.describe(pid);
        },
      },
    });
    await expect(late.up({ open: false })).rejects.toMatchObject({
      details: { reason: 'timeout' },
    });
    expect(w.killed).toEqual([5001]);
  });

  it('names an early exit and a silent server', async () => {
    const w = world();
    w.state.spawnBehaviour = 'exits';
    await expect(w.launcher.up({ open: true })).rejects.toMatchObject({
      details: { reason: 'exited', exitCode: 1, log: 'E:\\data\\logs\\server-console.log' },
    });
    expect(w.state.record).toBeUndefined();
    expect(w.opened).toEqual([]);
    const silent = world();
    silent.state.spawnBehaviour = 'hangs';
    await expect(silent.launcher.up({ open: false })).rejects.toMatchObject({
      code: 'INTERNAL',
      details: { reason: 'timeout', log: 'E:\\data\\logs\\server-console.log' },
    });
  });
});

describe('studio up: the start lock', () => {
  it('is taken to start a server and given back after it, also after a failure', async () => {
    const w = world();
    await w.launcher.up({ open: false });
    expect([w.state.locksTaken, w.state.locksReleased]).toEqual([1, 1]);

    const failing = world();
    failing.state.spawnBehaviour = 'exits';
    await expect(failing.launcher.up({ open: false })).rejects.toThrow();
    expect([failing.state.locksTaken, failing.state.locksReleased]).toEqual([1, 1]);
  });

  it('is not needed to reuse a running server', async () => {
    const w = world();
    w.state.probe = { kind: 'ours', health: { ok: true, version: '0.0.0', build: 'dev', pid: 77 } };
    w.state.lockHeld = true;
    expect(await w.launcher.up({ open: false })).toMatchObject({ action: 'already-running' });
    expect(w.state.locksTaken).toBe(0);
  });

  it('waits for another launcher that holds it, then finds the studio running and spawns nothing', async () => {
    const w = world();
    w.state.lockHeld = true;
    // The other launcher finishes its start 4 s later: the studio answers and the lock is free.
    w.state.tick = (nowMs) => {
      if (nowMs >= T0_MS + 4000) {
        w.state.probe = {
          kind: 'ours',
          health: { ok: true, version: '0.0.0', build: 'dev', pid: 88 },
        };
        w.state.lockHeld = false;
      }
    };
    const up = await w.launcher.up({ open: false });
    expect(up).toMatchObject({ action: 'already-running', pid: 88 });
    expect(w.state.spawned).toBe(0);
  });

  it('gives up after 60 s when another launcher never lets go', async () => {
    const w = world();
    w.state.lockHeld = true;
    await expect(w.launcher.up({ open: false })).rejects.toMatchObject({
      code: 'INTERNAL',
      details: { reason: 'busy' },
    });
    expect(w.state.spawned).toBe(0);
  });

  it('after a long wait for the lock the start still gets its own 60 s, and its failure is a timeout', async () => {
    const w = world();
    w.state.lockHeld = true;
    w.state.spawnBehaviour = 'hangs';
    w.state.tick = (nowMs) => {
      if (nowMs >= T0_MS + 55_000) w.state.lockHeld = false;
    };
    await expect(w.launcher.up({ open: false })).rejects.toMatchObject({
      details: { reason: 'timeout' },
    });
    expect(w.state.spawned).toBe(1);
  });

  it('a recorded server that runs but never answers is busy, not stopped', async () => {
    const w = world();
    const facts = w.startProcess(700);
    w.state.record = { pid: 700, startedAt: facts.startedAt, exePath: EXE, port: PORT };
    await expect(w.launcher.up({ open: false })).rejects.toMatchObject({
      details: { reason: 'busy', pid: 700 },
    });
    expect(w.killed).toEqual([]);
  });

  it('refuses a foreign program that took the port while it waited', async () => {
    const w = world();
    w.state.lockHeld = true;
    w.state.tick = (nowMs) => {
      if (nowMs >= T0_MS + 2000) {
        w.state.probe = { kind: 'foreign', status: 200 };
        w.state.lockHeld = false;
      }
    };
    await expect(w.launcher.up({ open: false })).rejects.toMatchObject({
      details: { reason: 'port-answers' },
    });
    expect(w.state.spawned).toBe(0);
  });
});
