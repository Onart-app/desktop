import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { claimTestPort } from '@onart/test-kit';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { ENGINE_SECRET_HEADER, engineAuthHeaders } from '../comfy/engine-secret.ts';
import { makeEngineLauncher, parseLaunchLine } from './engine-launcher.ts';

import type { EngineOutputWriter } from './engine-launcher.ts';
import type { ProcessFacts, ProcessInfo } from '@onart/core';

const HOME = 'E:\\MyStudio\\engines\\comfy';
const DATA = 'E:\\MyStudio\\data';

/**
 * The port the launch lines name and the launcher is asked for: claimed, never a fixed number. No engine binds it (the
 * launchers here are stand-ins), but the secret registry and the launch line key on it.
 */
const claim = await claimTestPort();
process.env.LAUNCH_PORT = String(claim.port);
afterAll(() => {
  delete process.env.LAUNCH_PORT;
  claim.release();
});

/**
 * A launcher that never prints its launch line and holds its stdout open in a grandchild, which lives until the test
 * writes RELEASE_MARKER (or its folder is gone): the pipes close only when the test lets them.
 */
const SILENT_LAUNCHER = String.raw`const { spawn } = require('node:child_process');
const { writeFileSync } = require('node:fs');
const holder = "const { existsSync } = require('node:fs'); const { dirname } = require('node:path'); const marker = process.env.RELEASE_MARKER; setInterval(() => { if (existsSync(marker) || !existsSync(dirname(marker))) process.exit(0); }, 50);";
spawn(process.execPath, ['-e', holder], { stdio: 'inherit' });
process.stdin.on('end', () => writeFileSync(process.env.STDIN_MARKER, 'ended'));
process.stdin.resume();
setInterval(() => {}, 1000);
`;

/** Resolves once a child process has written `file`; a child that never does is the hang the 30 s limit ends. */
const untilFile = async (file: string): Promise<void> => {
  while (!existsSync(file)) {
    await new Promise((done) => setTimeout(done, 10));
  }
};

const factsOf = (pid: number, exePath: string, commandLine: string): ProcessFacts => ({
  pid,
  parentPid: 1,
  exePath,
  commandLine,
  startedAt: '2026-10-16T10:00:00.000Z',
});

const OWN_CMD = `python.exe ${HOME}\\launch.py --data-dir ${DATA}`;

let dir: string | undefined;
afterEach(async () => {
  delete process.env.STDIN_MARKER;
  delete process.env.RELEASE_MARKER;
  delete process.env.REPORT_FILE;
  if (dir !== undefined) {
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
    dir = undefined;
  }
});

describe('parseLaunchLine', () => {
  it('reads the launch line and ignores anything else', () => {
    const line = JSON.stringify({
      event: 'launch',
      pid: 12,
      ppid: 11,
      port: claim.port,
      comfyui: '0.40.0',
      python: '3.12',
    });
    expect(parseLaunchLine(line)).toMatchObject({ pid: 12, ppid: 11, port: claim.port });
    expect(parseLaunchLine('hello')).toBeUndefined();
    expect(parseLaunchLine('{"event":"other"}')).toBeUndefined();
  });
});

describe('makeEngineLauncher when no launch line comes', () => {
  it('ends stdin, reaps only our own tree, and resolves from the timer (not from close)', async () => {
    dir = await mkdtemp(join(tmpdir(), 'engine-launcher-'));
    const script = join(dir, 'silent.cjs');
    await writeFile(script, SILENT_LAUNCHER);
    const marker = join(dir, 'stdin-ended');
    process.env.STDIN_MARKER = marker;
    const release = join(dir, 'release-pipes');
    process.env.RELEASE_MARKER = release;
    const terminated: number[] = [];
    const info: ProcessInfo = {
      describe: async (pid) => {
        await untilFile(marker); // the launcher saw stdin end: the reap comes after it, however slow the PC
        return pid === 1 ? undefined : factsOf(pid, `${HOME}\\.venv\\Scripts\\python.exe`, OWN_CMD);
      },
      portOwner: () => Promise.resolve(undefined),
      tree: (pid) =>
        Promise.resolve([
          factsOf(pid, `${HOME}\\.venv\\Scripts\\python.exe`, OWN_CMD),
          factsOf(pid + 1, `${HOME}\\.venv\\Scripts\\python.exe`, OWN_CMD),
          factsOf(pid + 2, 'C:\\Other\\tool.exe', 'tool.exe'),
        ]),
      terminate: (facts) => {
        terminated.push(facts.pid);
        return Promise.resolve('terminated');
      },
    };
    const launcher = makeEngineLauncher({
      install: {
        python: process.execPath,
        launch: script,
        comfyDir: dir,
        modelPaths: join(dir, 'paths.yaml'),
      },
      dataDir: dir,
      logFile: join(dir, 'engine.log'),
      info,
      identity: { home: HOME, dataDir: DATA },
      launchTimeoutMs: 300,
    });

    // The grandchild holds the pipes open until released below: a start that waited for 'close' would never settle here.
    const result = await launcher.start(claim.port);
    await writeFile(release, 'go');

    expect(result).toMatchObject({ kind: 'exited', code: null });
    expect(result.kind === 'exited' ? result.reason : '').toMatch(/no launch line within 300 ms/);
    expect(terminated).toHaveLength(2); // the launcher and its own child, never the foreign one
    expect(terminated[0]).toBe((terminated[1] ?? 0) + 1); // deepest first
    expect(existsSync(marker)).toBe(true);
  });
});

/** A launcher that prints its launch line and a line, then one more line on stdout and stderr once its stdin ends. */
const TALKING_LAUNCHER = String.raw`const launch = { event: 'launch', pid: process.pid, ppid: 1, port: Number(process.env.LAUNCH_PORT), comfyui: '0.40.0', python: '3.12' };
process.stdout.write(JSON.stringify(launch) + '\nstudio line, unbuffered ' + process.env.PYTHONUNBUFFERED + ', io ' + process.env.PYTHONIOENCODING + '\n');
process.stdin.on('end', () => {
  process.stderr.write('session error line\n');
  process.stdout.write('session line\n', () => process.exit(0));
});
process.stdin.resume();
`;

/** A launcher that prints its launch line and then 40 lines of 50 bytes, and ends when its stdin does. */
const CHATTY_LAUNCHER = String.raw`const launch = { event: 'launch', pid: process.pid, ppid: 1, port: Number(process.env.LAUNCH_PORT), comfyui: '0.40.0', python: '3.12' };
let out = JSON.stringify(launch) + '\n';
for (let i = 0; i < 40; i += 1) out += 'chatter ' + i + ' ' + 'x'.repeat(40 - String(i).length) + '\n';
process.stdout.write(out);
process.stdin.on('end', () => process.stdout.write('', () => process.exit(0)));
process.stdin.resume();
`;

describe('makeEngineLauncher routes the output', () => {
  it('gives what comes while the route names a writer to it, and nothing of it to engine.log', async () => {
    dir = await mkdtemp(join(tmpdir(), 'engine-launcher-'));
    const script = join(dir, 'talking.cjs');
    await writeFile(script, TALKING_LAUNCHER);
    const logFile = join(dir, 'engine.log');
    const routed: string[] = [];
    const routing: { to: EngineOutputWriter | undefined } = { to: undefined };
    const launcher = makeEngineLauncher({
      install: { python: process.execPath, launch: script, comfyDir: dir, modelPaths: '' },
      dataDir: dir,
      logFile,
      route: () => routing.to,
      info: {
        describe: () => Promise.resolve(undefined),
        portOwner: () => Promise.resolve(undefined),
        tree: () => Promise.resolve([]),
        terminate: () => Promise.resolve('terminated'),
      },
      identity: { home: HOME, dataDir: DATA },
    });

    const result = await launcher.start(claim.port);
    if (result.kind !== 'launched') {
      throw new Error(`the launcher did not start: ${result.reason}`);
    }
    await waitFor(
      // the write stream opens the file after `start` answered: until then there is no file
      async () => (await readFile(logFile, 'utf8').catch(() => '')).includes('studio line'),
      'the studio line in the log',
    );
    // a job of the session now holds the lane
    routing.to = (data) => {
      routed.push(String(data));
    };
    result.handle.closeStdin();
    await result.handle.exited;

    const studio = await readFile(logFile, 'utf8');
    expect(studio).toContain('unbuffered 1, io utf-8'); // a line comes when it is written; a character outside the code page cannot end the queue
    expect(studio).not.toContain('session');
    const session = routed.join('');
    expect(session).toContain('session line');
    expect(session).toContain('session error line');
  });
});

describe('makeEngineLauncher when engine.log cannot be written', () => {
  it('drops the lines and goes on: the start and the exit still answer', async () => {
    dir = await mkdtemp(join(tmpdir(), 'engine-launcher-'));
    const script = join(dir, 'talking.cjs');
    await writeFile(script, TALKING_LAUNCHER);
    const logFile = join(dir, 'engine.log');
    await mkdir(logFile); // a folder where the log should be: opening it fails with EISDIR
    const launcher = makeEngineLauncher({
      install: { python: process.execPath, launch: script, comfyDir: dir, modelPaths: '' },
      dataDir: dir,
      logFile,
      info: {
        describe: () => Promise.resolve(undefined),
        portOwner: () => Promise.resolve(undefined),
        tree: () => Promise.resolve([]),
        terminate: () => Promise.resolve('terminated'),
      },
      identity: { home: HOME, dataDir: DATA },
    });

    const result = await launcher.start(claim.port);
    if (result.kind !== 'launched') {
      throw new Error(`the launcher did not start: ${result.reason}`);
    }
    result.handle.closeStdin();
    expect(await result.handle.exited).toBe(0); // an unhandled stream error would have failed the run
  });
});

/** Starts a launcher over an `engine.log` of 10 MiB + 1 B and ends it; the log folder is `dir`. */
const startOverLargeLog = async (prepare?: (folder: string) => Promise<void>): Promise<void> => {
  dir = await mkdtemp(join(tmpdir(), 'engine-launcher-'));
  await prepare?.(dir);
  const script = join(dir, 'talking.cjs');
  await writeFile(script, TALKING_LAUNCHER);
  const logFile = join(dir, 'engine.log');
  await writeFile(logFile, Buffer.alloc(10 * 1024 * 1024 + 1));
  const launcher = makeEngineLauncher({
    install: { python: process.execPath, launch: script, comfyDir: dir, modelPaths: '' },
    dataDir: dir,
    logFile,
    info: {
      describe: () => Promise.resolve(undefined),
      portOwner: () => Promise.resolve(undefined),
      tree: () => Promise.resolve([]),
      terminate: () => Promise.resolve('terminated'),
    },
    identity: { home: HOME, dataDir: DATA },
  });
  const result = await launcher.start(claim.port);
  if (result.kind !== 'launched') {
    throw new Error(`the launcher did not start: ${result.reason}`);
  }
  result.handle.closeStdin();
  await result.handle.exited;
};

describe('makeEngineLauncher bounds engine.log', () => {
  it('moves a log over 10 MiB to engine.1.log and starts a new one', async () => {
    await startOverLargeLog();

    expect((await stat(join(dir ?? '', 'engine.1.log'))).size).toBe(10 * 1024 * 1024 + 1);
    expect((await stat(join(dir ?? '', 'engine.log'))).size).toBeLessThan(1024);
  });

  it('rotates engine.log while the engine runs, keeping one older generation and every line', async () => {
    dir = await mkdtemp(join(tmpdir(), 'engine-launcher-'));
    const script = join(dir, 'chatty.cjs');
    await writeFile(script, CHATTY_LAUNCHER);
    const launcher = makeEngineLauncher({
      install: { python: process.execPath, launch: script, comfyDir: dir, modelPaths: '' },
      dataDir: dir,
      logFile: join(dir, 'engine.log'),
      rotateBytes: 500,
      info: {
        describe: () => Promise.resolve(undefined),
        portOwner: () => Promise.resolve(undefined),
        tree: () => Promise.resolve([]),
        terminate: () => Promise.resolve('terminated'),
      },
      identity: { home: HOME, dataDir: DATA },
    });
    const result = await launcher.start(claim.port);
    if (result.kind !== 'launched') {
      throw new Error(`the launcher did not start: ${result.reason}`);
    }
    result.handle.closeStdin();
    await result.handle.exited;

    expect(existsSync(join(dir, 'engine.2.log'))).toBe(false);
    const older = await readFile(join(dir, 'engine.1.log'), 'utf8');
    const current = await readFile(join(dir, 'engine.log'), 'utf8');
    expect(Buffer.byteLength(older)).toBeGreaterThan(500);
    expect(Buffer.byteLength(current)).toBeLessThan(1000);
    expect(current).toContain('chatter 39 ');
  });

  it('starts all the same when the log cannot be moved, and appends to it', async () => {
    // a folder with content where the older generation should go makes the rename fail, as a log another program holds does
    await startOverLargeLog(async (folder) => {
      await mkdir(join(folder, 'engine.1.log'));
      await writeFile(join(folder, 'engine.1.log', 'inside'), 'x');
    });

    expect((await stat(join(dir ?? '', 'engine.log'))).size).toBeGreaterThan(10 * 1024 * 1024);
  });
});

/** A launcher that reports to `REPORT_FILE` what it was handed (its environment's secret, whether its arguments name it). */
const REPORTING_LAUNCHER = String.raw`const { writeFileSync } = require('node:fs');
const secret = process.env.ONART_ENGINE_SECRET;
writeFileSync(process.env.REPORT_FILE, JSON.stringify({ secret, inArguments: process.argv.join(' ').includes(secret) }));
const launch = { event: 'launch', pid: process.pid, ppid: 1, port: Number(process.env.LAUNCH_PORT), comfyui: '0.40.0', python: '3.12' };
process.stdout.write(JSON.stringify(launch) + '\n');
process.stdin.on('end', () => process.exit(0));
process.stdin.resume();
`;

describe('makeEngineLauncher hands the engine its secret', () => {
  it('makes one per start, in the environment and not the arguments, held for the client until the engine ends', async () => {
    dir = await mkdtemp(join(tmpdir(), 'engine-launcher-'));
    const script = join(dir, 'reporting.cjs');
    await writeFile(script, REPORTING_LAUNCHER);
    const report = join(dir, 'report.json');
    process.env.REPORT_FILE = report;
    const launcher = makeEngineLauncher({
      install: { python: process.execPath, launch: script, comfyDir: dir, modelPaths: '' },
      dataDir: dir,
      logFile: join(dir, 'engine.log'),
      info: {
        describe: () => Promise.resolve(undefined),
        portOwner: () => Promise.resolve(undefined),
        tree: () => Promise.resolve([]),
        terminate: () => Promise.resolve('terminated'),
      },
      identity: { home: HOME, dataDir: DATA },
    });

    const result = await launcher.start(claim.port);
    if (result.kind !== 'launched') {
      throw new Error(`the launcher did not start: ${result.reason}`);
    }
    const handed = JSON.parse(await readFile(report, 'utf8')) as {
      secret: string;
      inArguments: boolean;
    };
    expect(handed.inArguments).toBe(false);
    expect(handed.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(engineAuthHeaders(claim.port)).toEqual({ [ENGINE_SECRET_HEADER]: handed.secret });

    result.handle.closeStdin();
    await result.handle.exited;
    expect(engineAuthHeaders(claim.port)).toEqual({});
  });
});
