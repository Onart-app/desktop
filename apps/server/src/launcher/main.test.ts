import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { claimTestPort } from '@onart/test-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { isProcessAlive } from './process-alive.ts';

import type { ClaimedPort } from '@onart/test-kit';

const MAIN = fileURLToPath(new URL('./main.ts', import.meta.url));

interface Run {
  code: number;
  json: Record<string, unknown>;
}

let dataDir: string;
let port: number;
let claim: ClaimedPort | undefined;

/** The launcher's JSON answer; what it printed instead when it was cut off before one. */
const answerOf = (stdout: string): Record<string, unknown> => {
  try {
    return JSON.parse(stdout) as Record<string, unknown>;
  } catch {
    return { unparsed: stdout };
  }
};

const studio = (...args: string[]): Promise<Run> =>
  new Promise((resolve) => {
    execFile(
      process.execPath,
      [MAIN, ...args, '--data-dir', dataDir, '--port', String(port)],
      { windowsHide: true, timeout: 90_000 },
      (error, stdout) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : -1;
        resolve({ code, json: answerOf(stdout) });
      },
    );
  });

/** What the server printed to its console log (the temp folder goes after the test), or why none. */
const serverConsoleLog = (): string => {
  try {
    return readFileSync(join(dataDir, 'logs', 'server-console.log'), 'utf8');
  } catch (error) {
    return `no console log: ${String(error)}`;
  }
};

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'launcher-'));
  // A claimed port of the 93xx test range: a port asked from the system (port 0) is drawn from the
  // range every outgoing connection and every other test's server takes from, and the real server
  // binds it seconds later, so another process could hold it by then.
  claim = await claimTestPort();
  port = claim.port;
});
afterAll(async () => {
  await studio('down');
  claim?.release();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

// The real cycle on Windows: a detached node.exe, PowerShell CIM facts, system.shutdown.
describe('studio up / status / down (real processes)', { timeout: 120_000 }, () => {
  it('starts one server, reuses it, reports it and stops it without an orphan', async () => {
    const up = await studio('up');
    // a failed start shows the launcher's own error beside the server's console log
    expect(up.code === 0 ? up : { ...up, consoleLog: serverConsoleLog() }).toMatchObject({
      code: 0,
      json: { state: 'running', action: 'started', managed: true, port },
    });
    const pid = up.json.pid as number;

    const record = JSON.parse(readFileSync(join(dataDir, 'run', 'studio.pid'), 'utf8')) as {
      exePath: string;
    };
    expect(record).toMatchObject({ pid, port });
    expect(record.exePath.toLowerCase()).toBe(process.execPath.toLowerCase());
    const home = await fetch(`http://127.0.0.1:${String(port)}/`, { redirect: 'manual' });
    expect(home.status).toBe(302);
    expect(home.headers.get('location')).toBe('/app/');

    expect((await studio('up')).json).toMatchObject({ action: 'already-running', pid });
    expect((await studio('status')).json).toMatchObject({ state: 'running', pid, managed: true });

    expect((await studio('down')).json).toEqual({ state: 'stopped', action: 'stopped', pid });
    expect(isProcessAlive(pid)).toBe(false);
    expect((await studio('status')).json).toMatchObject({ state: 'stopped', pid: null });
  });
});
