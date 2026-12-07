import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeWindowsProcessInfo } from '../engine/windows-processes.ts';
import { fakeLlamaCommand, freeLocalPort } from './fake-llama-launch.ts';
import { makeLlamaLauncher } from './llama-launcher.ts';
import { makeLlamaProbe } from './llama-probe.ts';
import { makeLogTail } from './log-tail.ts';

import type { FakeLlamaOptions } from './fake-llama-launch.ts';
import type { LlmLaunch, ProcessFacts, ProcessInfo } from '@onart/core';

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
  dir = await mkdtemp(join(tmpdir(), 'infra-llama-launcher-'));
  logFile = join(dir, 'logs', 'llm.log');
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

/** The facts a fake process table gives for any pid, remembering what it was asked. */
const factsInfo = (): Pick<ProcessInfo, 'describe'> & { asked: number[] } => {
  const asked: number[] = [];
  return {
    asked,
    describe: (pid): Promise<ProcessFacts | undefined> => {
      asked.push(pid);
      return Promise.resolve({
        pid,
        parentPid: process.pid,
        exePath: process.execPath,
        commandLine: 'node fake',
        startedAt: '2026-10-19T10:00:00.000Z',
      });
    },
  };
};

/** A launch of the fake llama-server on a free port. */
const launchOf = async (
  options: FakeLlamaOptions = {},
): Promise<{ launch: LlmLaunch; port: number }> => {
  const port = await freeLocalPort();
  const { exe, args } = fakeLlamaCommand(options, [
    '-m',
    'C:\\models\\x.gguf',
    '--alias',
    'onart-llm',
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
  ]);
  return { launch: { exe, args, logFile }, port };
};

/** Polls until `path` is gone; one that stays is the hang the 30 s limit ends. */
const untilGone = async (path: string): Promise<void> => {
  while (existsSync(path)) {
    await new Promise((done) => setTimeout(done, 20));
  }
};

/** Polls `/health` until it says `wanted`; a server that never does is the hang the 30 s limit ends. */
const untilHealth = async (port: number, wanted: 'ready' | 'loading'): Promise<void> => {
  const probe = makeLlamaProbe();
  while ((await probe.health(port)) !== wanted) {
    await new Promise((done) => setTimeout(done, 50));
  }
};

describe('makeLlamaLauncher', () => {
  it('starts the process hidden, gives its facts and offset 0, and logs its output', async () => {
    const info = factsInfo();
    // The load lasts until the test writes this file, not for a time a slow start could outlast.
    const loaded = join(dir, 'loaded');
    const { launch, port } = await launchOf({ loadUntilFile: loaded });

    const run = await makeLlamaLauncher({ info }).start(launch);
    track(run.handle.pid, run.handle.exited());

    expect(run.handle.pid).toBeGreaterThan(0);
    expect(info.asked).toEqual([run.handle.pid]);
    expect(run.facts.pid).toBe(run.handle.pid);
    expect(run.logOffset).toBe(0);
    await untilHealth(port, 'loading');
    await writeFile(loaded, 'ok');
    await untilHealth(port, 'ready');
    const log = await readFile(logFile, 'utf8');
    expect(log).toMatch(/^--- \d{4}-\d\d-\d\dT[\d:.]+Z start /);
    expect(log).toContain(`server is listening on http://127.0.0.1:${String(port)}`);
  });

  it('settles exited() with the exit code when the process ends, reports a crash, and removes its slot folder', async () => {
    const { launch, port } = await launchOf();
    const slotDir = join(dir, 'run', 'llm-slots');

    const run = await makeLlamaLauncher({ info: factsInfo() }).start({ ...launch, slotDir });
    track(run.handle.pid, run.handle.exited());
    expect(existsSync(slotDir)).toBe(true); // llama-server refuses a --slot-save-path that is no folder
    await untilHealth(port, 'ready');
    // the crash comes when the test asks, after it saw the server ready: a crash on a timer could beat the first look
    await fetch(`http://127.0.0.1:${String(port)}/fake/crash`, { method: 'POST' }).catch(
      () => undefined, // the process ends without an answer
    );

    expect(await run.handle.exited()).toEqual({ code: 139 });
    expect(await run.handle.exited()).toEqual({ code: 139 }); // the same answer again
    await untilGone(slotDir);
  });

  it('appends a second run to the log and reports where it began, so old words are not read', async () => {
    const launcher = makeLlamaLauncher({ info: factsInfo() });
    const failing = await launchOf({ fail: 'oom' });
    const first = await launcher.start(failing.launch);
    await first.handle.exited();
    const ok = await launchOf();

    const second = await launcher.start(ok.launch);
    track(second.handle.pid, second.handle.exited());
    await untilHealth(ok.port, 'ready');

    expect(second.logOffset).toBeGreaterThan(0);
    const tail = makeLogTail();
    expect(await tail.tail(logFile, 0, 100_000)).toContain('out of memory');
    const thisRun = await tail.tail(logFile, second.logOffset, 100_000);
    expect(thisRun).toContain('server is listening');
    expect(thisRun).not.toContain('out of memory');
  });

  it('reads the failure words of a start that exits at once', async () => {
    const { launch } = await launchOf({ fail: 'arch' });

    const run = await makeLlamaLauncher({ info: factsInfo() }).start(launch);

    expect(await run.handle.exited()).toEqual({ code: 1 });
    expect(await makeLogTail().tail(logFile, run.logOffset, 10_000)).toContain(
      'unknown model architecture',
    );
  });

  it.runIf(process.platform === 'win32')(
    'gets the real facts of its child from Windows',
    async () => {
      const info = makeWindowsProcessInfo();
      const { launch } = await launchOf();

      // one PowerShell call, the launcher's own (seconds, and more under heavy load); that a verified terminate
      // matches such facts is the process table's own test (`windows-processes.test.ts`)
      const run = await makeLlamaLauncher({ info }).start(launch);
      track(run.handle.pid, run.handle.exited());

      expect(run.facts.pid).toBe(run.handle.pid);
      expect(run.facts.exePath?.toLowerCase()).toBe(process.execPath.toLowerCase());
      expect(run.facts.commandLine).toContain('fake-llama-server.ts');
      expect(run.facts.startedAt).toMatch(/Z$/);
    },
    30_000,
  );
});
