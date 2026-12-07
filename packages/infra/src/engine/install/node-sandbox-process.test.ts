import { copyFile, link, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startSandbox } from './node-sandbox.ts';

import type { ProcessInfo } from '@onart/core';

/** The stub's `launch.py`, run by node: the launcher's stdin leash and its launch line; `after` is what the engine then does. */
const launchPy = (after: string): string => `
const http = require('node:http');
const { writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');
const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
process.stdin.on('end', () => process.exit(15));
process.stdin.resume();
const port = Number(arg('--port'));
const asked = join(dirname(arg('--data-dir')), 'asked');
console.log(JSON.stringify({ event: 'launch', pid: process.pid, port, comfyui: '0.0.0' }));
${after}
`;

/** Takes every request and never answers it, and leaves a mark that a request came. */
const NEVER_ANSWERS = `http.createServer(() => writeFileSync(asked, '')).listen(port, '127.0.0.1');`;
/** Answers the readiness poll only. */
const ANSWERS_THE_POLL = `http.createServer((request, response) => {
  if (request.url === '/system_stats') response.end('{}');
}).listen(port, '127.0.0.1');`;

let home: string;
const started: number[] = [];
const info = {
  describe: (pid: number) => {
    started.push(pid);
    return Promise.resolve(undefined);
  },
} as unknown as ProcessInfo;

/** The stub engine's own start, in a fresh folder of the home. */
async function start(after: string, options: { signal?: AbortSignal; readyMs?: number } = {}) {
  await writeFile(join(home, 'launch.py'), launchPy(after));
  const dir = await mkdtemp(join(home, 'box-'));
  const sandbox = startSandbox({
    home,
    dir,
    info,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    readyTimeoutMs: options.readyMs ?? 60_000, // past vitest's limit: a wait that does not end by itself fails the test
  });
  return { dir, sandbox };
}

const gone = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
};

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'node-sandbox-'));
  await mkdir(join(home, '.venv', 'Scripts'), { recursive: true });
  // a package scope of its own: node runs the stub `launch.py` as a plain script
  await writeFile(join(home, 'package.json'), '{}');
  const python = join(home, '.venv', 'Scripts', 'python.exe');
  await link(process.execPath, python).catch(() => copyFile(process.execPath, python));
});

afterAll(async () => {
  await rm(home, { recursive: true, force: true, maxRetries: 5 });
});

describe('a sandbox engine that goes wrong', () => {
  it('reports a crash after the launch line at once, with its folder gone', async () => {
    const { dir, sandbox } = await start('process.exit(3);');

    await expect(sandbox).rejects.toThrow(/exited with 3/);

    expect(existsSync(dir)).toBe(false);
  });

  it('keeps to its limit when the engine takes a request and never answers', async () => {
    const { dir, sandbox } = await start(NEVER_ANSWERS, { readyMs: 1 });

    await expect(sandbox).rejects.toThrow(/did not answer/);

    expect(gone(started.at(-1) ?? 0)).toBe(true);
    expect(existsSync(dir)).toBe(false);
  });

  it('ends at a cancel while a poll hangs: its process and folder gone', async () => {
    const abort = new AbortController();
    const { dir, sandbox } = await start(NEVER_ANSWERS, { signal: abort.signal });
    const ended = expect(sandbox).rejects.toThrow('cancelled');

    await waitFor(() => existsSync(join(dir, 'asked')), 'the first poll to reach the engine');
    abort.abort(new Error('cancelled'));
    await ended;

    expect(gone(started.at(-1) ?? 0)).toBe(true);
    expect(existsSync(dir)).toBe(false);
  });

  it('ends a cancel given before the start without waiting for a launch line', async () => {
    const abort = new AbortController();
    abort.abort(new Error('cancelled'));
    const { dir, sandbox } = await start('', { signal: abort.signal });

    await expect(sandbox).rejects.toThrow('cancelled');

    expect(existsSync(dir)).toBe(false);
  });

  it('ends a read the engine never answers at a cancel, and stop then ends the engine', async () => {
    const abort = new AbortController();
    const { dir, sandbox } = await start(ANSWERS_THE_POLL, { signal: abort.signal });
    const running = await sandbox;

    const read = running.get('/object_info');
    abort.abort(new Error('cancelled'));
    await expect(read).rejects.toThrow('cancelled');
    await running.stop();

    expect(gone(running.pids.engine)).toBe(true);
    expect(existsSync(dir)).toBe(false);
  });
});
