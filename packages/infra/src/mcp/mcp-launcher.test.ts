import { createServer } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MCP_PORT_BUSY_EXIT } from '@onart/contracts';

import { makeWindowsProcessInfo } from '../engine/windows-processes.ts';
import { freeLocalPort } from '../llm/fake-llama-launch.ts';
import { fakeMcpCommand } from './fake-mcp-launch.ts';
import { makeMcpLauncher } from './mcp-launcher.ts';
import { makePortProbe } from '../engine/port-probe.ts';

import type { FakeMcpServerOptions } from './fake-mcp-launch.ts';
import type { McpLaunch, McpProcessHandle } from '@onart/core';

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
  dir = await mkdtemp(join(tmpdir(), 'infra-mcp-launcher-'));
  logFile = join(dir, 'logs', 'mcp.log');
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

const launchOf = async (
  options: FakeMcpServerOptions = {},
): Promise<{ launch: McpLaunch; port: number }> => {
  const port = await freeLocalPort();
  const { exe, args } = fakeMcpCommand(port, options);
  return { launch: { exe, args, env: { ONART_URL: 'http://127.0.0.1:1' }, logFile }, port };
};

const info = {
  describe: (pid: number) =>
    Promise.resolve({
      pid,
      parentPid: process.pid,
      exePath: process.execPath,
      commandLine: 'node fake',
      startedAt: '2026-10-19T10:00:00.000Z',
    }),
};

const listening = async (port: number): Promise<boolean> => {
  const probe = makePortProbe({ timeoutMs: 300 });
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await probe.listening(port)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
};

const exitOf = async (handle: McpProcessHandle): Promise<number | null> =>
  Promise.race([
    handle.exited().then(({ code }) => code),
    new Promise<never>((_, reject) =>
      setTimeout(() => {
        reject(new Error('the process did not exit'));
      }, 10_000),
    ),
  ]);

describe('makeMcpLauncher', () => {
  it('spawns the child, serves the port, and ends it when its stdin closes', async () => {
    const { launch, port } = await launchOf();
    const run = await makeMcpLauncher({ info }).start(launch);
    track(run.handle.pid, run.handle.exited());
    expect(run.facts.pid).toBe(run.handle.pid);
    expect(await listening(port)).toBe(true);
    run.handle.closeStdin();
    expect(await exitOf(run.handle)).toBe(0);
    expect(await makePortProbe({ timeoutMs: 300 }).listening(port)).toBe(false);
  });

  it('writes a start line to the log, creating its folder, and passes the environment on', async () => {
    const { launch } = await launchOf();
    const run = await makeMcpLauncher({
      info,
      now: () => Date.parse('2026-10-19T10:00:00.000Z'),
    }).start(launch);
    track(run.handle.pid, run.handle.exited());
    run.handle.closeStdin();
    await exitOf(run.handle);
    const log = await readFile(logFile, 'utf8');
    expect(log).toContain('--- 2026-10-19T10:00:00.000Z start ');
    expect(log).toContain('--port');
  });

  it('hands the exit code of a taken port to the caller', async () => {
    const { launch, port } = await launchOf();
    const blocker = createServer();
    await new Promise<void>((resolve) => blocker.listen(port, '127.0.0.1', resolve));
    try {
      const run = await makeMcpLauncher({ info }).start(launch);
      track(run.handle.pid, run.handle.exited());
      expect(await exitOf(run.handle)).toBe(MCP_PORT_BUSY_EXIT);
      expect(await readFile(logFile, 'utf8')).toContain('EADDRINUSE');
    } finally {
      blocker.close();
    }
  });

  it('reads real facts from the process table, ending a child that ignores stdin by a verified kill', async () => {
    const real = makeWindowsProcessInfo();
    const { launch, port } = await launchOf({ ignoreStdin: true });
    const run = await makeMcpLauncher({ info: real }).start(launch);
    track(run.handle.pid, run.handle.exited());
    expect(run.facts.exePath?.toLowerCase()).toBe(process.execPath.toLowerCase());
    expect(await listening(port)).toBe(true);
    run.handle.closeStdin();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await makePortProbe({ timeoutMs: 300 }).listening(port)).toBe(true);
    expect(await real.terminate(run.facts)).toBe('terminated');
    await exitOf(run.handle);
  }, 60_000);
});
