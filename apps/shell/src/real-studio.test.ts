/**
 * The real thing, once: our own studio, started through the launcher on a 93xx port
 * with its own temp data dir, attached to, refused for a foreign holder and for a database of a
 * newer version, and stopped through the launcher by its recorded PID. Real `node.exe`, real
 * PowerShell, no Electron, no GPU, never the user's studio (port 9240, `data/`).
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { studioOrigin } from './guards.ts';
import { fetchHealthPort } from './health-probe.ts';
import { nodeLauncherRunner } from './launcher-runner.ts';
import { fileLogTail } from './log-tail.ts';
import { ensureStudio, launcherArgs } from './server-lifecycle.ts';
import { claimTestPort } from '@onart/test-kit';

import type { LifecycleConfig, StudioStart } from './server-lifecycle.ts';
import type { ClaimedPort } from '@onart/test-kit';
import type { Socket } from 'node:net';

/** The launcher's entry in the repo, as a path only: the shell never imports server code. */
const LAUNCHER_MAIN = fileURLToPath(new URL('../../server/src/launcher/main.ts', import.meta.url));
/** A dev server reports this build id (`DEV_BUILD_ID`). */
const DEV_BUILD = 'dev';

/** Whether a process with this PID exists. */
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/** Tries to listen on `port`; resolves the server, or undefined when the port is taken. */
const tryListen = (port: number) =>
  new Promise<ReturnType<typeof createServer> | undefined>((resolve) => {
    const server = createServer();
    server.once('error', () => {
      resolve(undefined);
    });
    server.listen(port, '127.0.0.1', () => {
      resolve(server);
    });
  });

let dataDir: string;
/** The port claim: concurrent runs of this file (another agent's gate) never share a port. */
let claim: ClaimedPort;
let config: LifecycleConfig;
let runner: ReturnType<typeof nodeLauncherRunner>;
let ports: Parameters<typeof ensureStudio>[0];
/** The PID of the server this file started, once known. */
let serverPid: number | undefined;

/** What the launcher printed on each run, newest last: a failed expectation carries it. */
const journal: string[] = [];
/** The assertion message: what the lifecycle answered and every launcher run so far. */
const trace = (start: StudioStart): string =>
  `${JSON.stringify(start)}\nlauncher runs:\n${journal.join('\n')}`;

const ensure = (buildId: string = DEV_BUILD): Promise<StudioStart> =>
  ensureStudio(ports, { ...config, buildId }, () => undefined);

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'shell-real-'));
  claim = await claimTestPort();
  const { port } = claim;
  // an explicit port: this studio is pinned to loopback, so no firewall prompt
  config = { dataDir, port, explicitPort: true, buildId: DEV_BUILD };
  runner = nodeLauncherRunner({
    nodeExe: process.execPath,
    launcherMain: LAUNCHER_MAIN,
    cwd: dataDir,
  });
  ports = {
    launcher: {
      run: async (command, args, timeoutMs) => {
        const began = Date.now();
        const run = await runner.run(command, args, timeoutMs);
        journal.push(`${command} after ${String(Date.now() - began)} ms: ${JSON.stringify(run)}`);
        return run;
      },
    },
    health: fetchHealthPort(() => studioOrigin(port)),
    logs: fileLogTail(),
  };
});

afterAll(async () => {
  // Stop what this file started, through the launcher only: system.shutdown, then the recorded
  // process identity (start time and image) checked in the same act as the kill. Never by the bare
  // PID: once the server is gone its number may belong to a stranger.
  await runner.run('down', launcherArgs(config), 60_000);
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  claim.release();
});

// One scenario on one studio, step after step (the first test starts it, the last two use the database it left): its tests keep
// their order when a run shuffles.
describe('the shell’s lifecycle on a real studio', { timeout: 180_000, shuffle: false }, () => {
  it('starts our own studio through the launcher, then attaches to it', async () => {
    expect(config.port).toBeGreaterThanOrEqual(9300);
    expect(config.port).toBeLessThanOrEqual(9399);

    const first = await ensure();
    expect(first, trace(first)).toEqual({ kind: 'ready', attached: false, port: config.port });
    const running = await ports.health.check();
    expect(running).toMatchObject({ ok: true, build: DEV_BUILD });
    serverPid = running?.pid;
    const record = JSON.parse(readFileSync(join(dataDir, 'run', 'studio.pid'), 'utf8')) as {
      pid: number;
      port: number;
    };
    expect(record).toMatchObject({ pid: serverPid, port: config.port });

    const second = await ensure();
    expect(second, trace(second)).toEqual({ kind: 'ready', attached: true, port: config.port });
    expect((await ports.health.check())?.pid).toBe(serverPid);
  });

  it('shows a mismatch when the shell is of another build than the running server', async () => {
    const mismatch = await ensure('0.0.0+other');
    expect(mismatch, trace(mismatch)).toEqual({
      kind: 'problem',
      problem: { kind: 'build-mismatch', server: DEV_BUILD, shell: '0.0.0+other' },
    });
  });

  it('stops the studio through the launcher by its PID, leaving no process behind', async () => {
    const down = await runner.run('down', launcherArgs(config), 60_000);
    expect(JSON.parse(down.stdout)).toEqual({
      state: 'stopped',
      action: 'stopped',
      pid: serverPid,
    });
    expect(serverPid !== undefined && alive(serverPid)).toBe(false);
    expect(await ports.health.check()).toBeUndefined();
  });

  it('refuses a foreign program on the port, naming its exe and PID', async () => {
    const holder = await tryListen(config.port);
    if (holder === undefined) throw new Error(`port ${String(config.port)} was taken meanwhile`);
    // Sockets that /health probes leave open would keep `close` waiting: destroy them with it.
    const sockets = new Set<Socket>();
    holder.on('connection', (socket) => {
      sockets.add(socket);
    });
    try {
      const start = await ensure();
      expect(start, trace(start)).toMatchObject({
        kind: 'problem',
        problem: { kind: 'port-held' },
      });
      if (start.kind !== 'problem' || start.problem.kind !== 'port-held') return;
      // The holder is this very test process.
      expect(start.problem.pid).toBe(process.pid);
      expect(start.problem.exePath?.toLowerCase()).toBe(process.execPath.toLowerCase());
    } finally {
      holder.close();
      for (const socket of sockets) socket.destroy();
    }
  });

  it('refuses a database written by a newer version, with the end of the log', async () => {
    // The first test left a database of this build; mark it as written by a version from the future.
    const db = new DatabaseSync(join(dataDir, 'studio.db'));
    try {
      db.prepare('INSERT INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)').run(
        999,
        '999-from-the-future',
        new Date().toISOString(),
      );
    } finally {
      db.close();
    }

    const start = await ensure();
    expect(start, trace(start)).toMatchObject({
      kind: 'problem',
      problem: { kind: 'database-newer' },
    });
    if (start.kind !== 'problem' || start.problem.kind !== 'database-newer') return;
    expect(start.problem.logTail).toContain('999-from-the-future');
    expect(await ports.health.check()).toBeUndefined();
  });
});
