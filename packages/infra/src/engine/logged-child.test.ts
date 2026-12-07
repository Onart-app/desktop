import { appendFileSync, closeSync, existsSync, openSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openRotatingLog, rotateRunningLog, spawnLogged, watchAdoptedLog } from './logged-child.ts';

import type { LoggedSpawn } from './logged-child.ts';
import type { ProcessInfo } from '@onart/core';

let dir: string;
let logFile: string;
/** Children this test started; `gone` is set the moment one exits, because a pid freed by an exit may be a stranger's. */
const started: { pid: number; gone: boolean }[] = [];
const track = (pid: number, exited: Promise<unknown>): void => {
  const entry = { pid, gone: false };
  started.push(entry);
  void exited.then(() => {
    entry.gone = true;
  });
};
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'infra-logged-child-'));
  logFile = join(dir, 'logs', 'child.log');
});
afterEach(async () => {
  for (const { pid, gone } of started.splice(0)) {
    if (gone) continue;
    try {
      process.kill(pid); // only processes this test started
    } catch {
      // already gone
    }
  }
  await rm(dir, { recursive: true, force: true, maxRetries: 10 });
});

const known: Pick<ProcessInfo, 'describe'> = {
  describe: (pid) =>
    Promise.resolve({
      pid,
      parentPid: process.pid,
      exePath: process.execPath,
      commandLine: 'node child',
      startedAt: '2026-10-19T10:00:00.000Z',
    }),
};

/** A child that says one word and ends, or (`lasting`) stays for 30 s. */
const spec = (extra: Partial<LoggedSpawn> = {}, lasting = false): LoggedSpawn => ({
  exe: process.execPath,
  args: ['-e', lasting ? 'setTimeout(() => {}, 30000)' : 'process.stdout.write("said\\n")'],
  logFile,
  mode: 'detached',
  startLine: 'the child',
  ...extra,
});

describe('the logs of a long run', () => {
  it('a log the studio writes rotates the moment a chunk takes it past the bound, keeps one older generation and loses no line', async () => {
    await mkdir(join(dir, 'logs'), { recursive: true });
    const log = openRotatingLog(logFile, 100, 0);
    // 39 bytes a line: the third line of each round crosses the bound of 100
    const lines = Array.from(
      { length: 11 },
      (_, i) => `line ${String(i).padStart(2, '0')} ${'x'.repeat(30)}\n`,
    );
    for (const line of lines) {
      log.write(line);
    }
    log.end();

    expect(readdirSync(join(dir, 'logs')).sort()).toEqual(['child.1.log', 'child.log']);
    expect(await readFile(join(dir, 'logs', 'child.1.log'), 'utf8')).toBe(
      lines.slice(6, 9).join(''),
    );
    expect(await readFile(logFile, 'utf8')).toBe(lines.slice(9).join(''));
  });

  it('empties the log of a child that holds it open, keeping every byte in the older generation', async () => {
    await mkdir(join(dir, 'logs'), { recursive: true });
    const held = openSync(logFile, 'a'); // the descriptor a spawned child writes through
    try {
      appendFileSync(held, 'A'.repeat(300));
      expect(await rotateRunningLog(logFile, 1000)).toBe(false);
      expect(await rotateRunningLog(logFile, 200)).toBe(true);
      appendFileSync(held, 'after');
    } finally {
      closeSync(held);
    }

    expect(await readFile(join(dir, 'logs', 'child.1.log'), 'utf8')).toBe('A'.repeat(300));
    expect(await readFile(logFile, 'utf8')).toBe('after');
  });
});

/** Whether a process with this pid exists (signal 0 only checks). */
const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('spawnLogged', () => {
  it('writes a start line and the output to the log, gives the facts and the exit code', async () => {
    const child = await spawnLogged(
      { info: known, now: () => Date.parse('2026-10-19T10:00:00.000Z') },
      spec(),
    );
    track(child.pid, child.exited);

    expect(child.facts.pid).toBe(child.pid);
    expect(child.logOffset).toBe(0);
    expect(child.stdin).toBeNull();
    expect(await child.exited).toEqual({ code: 0 });
    const log = await readFile(logFile, 'utf8');
    expect(log).toContain('--- 2026-10-19T10:00:00.000Z start the child\n');
    expect(log).toContain('said');
  });

  it('moves a log over the limit to <name>.1.log and starts a new one; a log at the limit stays', async () => {
    await mkdir(join(dir, 'logs'), { recursive: true });
    await writeFile(logFile, 'A'.repeat(300));
    await writeFile(join(dir, 'logs', 'child.1.log'), 'previous generation');

    const rotated = await spawnLogged({ info: known, rotateBytes: 200 }, spec());
    await rotated.exited;
    expect(rotated.logOffset).toBe(0);
    expect(await readFile(join(dir, 'logs', 'child.1.log'), 'utf8')).toBe('A'.repeat(300));
    expect(await readFile(logFile, 'utf8')).not.toContain('AAAA');

    const kept = await spawnLogged({ info: known, rotateBytes: 10_000 }, spec());
    await kept.exited;
    expect(kept.logOffset).toBeGreaterThan(0);
    expect(existsSync(join(dir, 'logs', 'child.2.log'))).toBe(false);
  });

  it('rotates the log of a child that is still running when it passes the bound, and the child goes on into the new one', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }); // only the launcher's own look is driven by hand
    try {
      const script =
        'process.stdout.write("B".repeat(5000)); setTimeout(() => process.stdout.write("after"), 400); setTimeout(() => {}, 30000)';
      const child = await spawnLogged(
        { info: known, rotateBytes: 1000, rotateCheckMs: 1000 },
        spec({ args: ['-e', script] }),
      );
      track(child.pid, child.exited);
      const older = join(dir, 'logs', 'child.1.log');
      await waitFor(async () => (await stat(logFile)).size > 5000, 'the child output');

      await vi.advanceTimersByTimeAsync(1000);
      await waitFor(() => existsSync(older), 'the older generation');

      await waitFor(
        async () => (await readFile(logFile, 'utf8')).includes('after'),
        'the child writing on',
      );
      expect(await readFile(older, 'utf8')).toContain('B'.repeat(5000));
      expect(await readFile(logFile, 'utf8')).not.toContain('BBBB');
      expect(existsSync(join(dir, 'logs', 'child.2.log'))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rotates the log of an adopted process past the bound, loses no line, and stops looking once the process is gone', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      await mkdir(join(dir, 'logs'), { recursive: true });
      let alive = true;
      const info: Pick<ProcessInfo, 'describe'> = {
        describe: (pid) => (alive ? known.describe(pid) : Promise.resolve(undefined)),
      };
      const older = join(dir, 'logs', 'child.1.log');
      await writeFile(logFile, 'A'.repeat(500));
      watchAdoptedLog({ info, rotateBytes: 100, rotateCheckMs: 1000 }, logFile, 4242);

      await vi.advanceTimersByTimeAsync(1000);
      await waitFor(async () => (await stat(logFile)).size === 0, 'the log emptied');
      expect(await readFile(older, 'utf8')).toBe('A'.repeat(500));

      alive = false;
      await vi.advanceTimersByTimeAsync(1000); // this look finds it gone and ends the watch
      await writeFile(logFile, 'B'.repeat(500));
      await vi.advanceTimersByTimeAsync(5000);
      expect((await stat(logFile)).size).toBe(500);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects for a program that does not exist', async () => {
    await expect(
      spawnLogged({ info: known }, spec({ exe: join(dir, 'no-such-program.exe') })),
    ).rejects.toThrow('Cannot start');
  });

  it('ends the child it spawned when the process table fails', async () => {
    let pid = 0;
    const failing: Pick<ProcessInfo, 'describe'> = {
      describe: (given) => {
        pid = given;
        return Promise.reject(new Error('PowerShell failed'));
      },
    };

    await expect(spawnLogged({ info: failing }, spec({}, true))).rejects.toThrow(
      'PowerShell failed',
    );

    expect(pid).toBeGreaterThan(0);
    for (let attempt = 0; attempt < 50 && isAlive(pid); attempt += 1) {
      await new Promise((done) => setTimeout(done, 50));
    }
    expect(isAlive(pid)).toBe(false);
  });

  it('gives stand-in facts for a process that is gone before it can be described', async () => {
    const gone: Pick<ProcessInfo, 'describe'> = { describe: () => Promise.resolve(undefined) };

    const child = await spawnLogged(
      { info: gone, now: () => Date.parse('2026-10-19T10:00:00Z') },
      spec(),
    );

    expect(child.facts).toMatchObject({
      pid: child.pid,
      exePath: process.execPath,
      startedAt: '2026-10-19T10:00:00.000Z',
    });
    expect(await child.exited).toEqual({ code: 0 });
  });
});
