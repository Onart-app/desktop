import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, rpc, seen, stopFakeStudio } from './testing/fake-studio.ts';

import type { RunLauncher } from './launcher-process.ts';
import type { SystemStatus } from '@onart/contracts';

// Every test points `dataDir` at a temp folder and the launcher at a fake: nothing here
// reads or writes the user's data/run or starts a process.

const LEAD_PORT = 9240;
const TEST_PORT = 9777;
const LEAD_TEXT = String(LEAD_PORT);
const TEST_TEXT = String(TEST_PORT);

let dataDir: string;
let calls: (readonly string[])[];
const launcher: RunLauncher = (args) => {
  calls.push(args);
  return Promise.resolve({
    exitCode: 0,
    stdout: `${JSON.stringify({ state: 'running', pid: 1, action: 'started' })}\n`,
    stderr: '',
  });
};

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'cli-target-'));
  calls = [];
});
afterEach(async () => {
  await stopFakeStudio();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

const record = (dir: string, port: number): void => {
  mkdirSync(join(dir, 'run'), { recursive: true });
  writeFileSync(
    join(dir, 'run', 'studio.pid'),
    JSON.stringify({
      pid: 4242,
      startedAt: '2026-10-16T10:00:00.000Z',
      exePath: 'E:\\MyStudio\\node_modules\\.bin\\node.exe',
      port,
    }),
  );
};

const run = (argv: string[], env: Record<string, string | undefined> = {}, dir = dataDir) =>
  gen(argv, env, launcher, { dataDir: dir });

describe.each(['up', 'down'] as const)('onart %s: the studio it acts on', (command) => {
  it('takes the data dir and no port when nothing names one', async () => {
    record(dataDir, LEAD_PORT);
    const { exitCode } = await run([command]);
    expect(exitCode).toBe(0);
    expect(calls).toEqual([[command, '--data-dir', dataDir]]);
  });

  it('aims at ONART_URL when the PID file records the same port', async () => {
    record(dataDir, TEST_PORT);
    const { exitCode } = await run([command], { ONART_URL: `http://127.0.0.1:${TEST_TEXT}/` });
    expect(exitCode).toBe(0);
    expect(calls).toEqual([[command, '--port', String(TEST_PORT), '--data-dir', dataDir]]);
  });

  it('refuses when ONART_URL names one studio and the PID file another', async () => {
    record(dataDir, LEAD_PORT);
    const { exitCode, json } = await run([command], {
      ONART_URL: `http://127.0.0.1:${TEST_TEXT}`,
    });
    expect(exitCode).toBe(1);
    expect(json).toMatchObject({
      error: {
        code: 'INVALID_INPUT',
        message: /ONART_URL names the studio on port 9777.*records.*9240/s,
        details: { port: TEST_PORT, recordedPort: LEAD_PORT },
      },
    });
    expect(calls).toEqual([]);
  });

  it('refuses --port against a PID file that records another port', async () => {
    record(dataDir, LEAD_PORT);
    const { exitCode, json } = await run([command, '--port', String(TEST_PORT)]);
    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { message: /--port names/ } });
    expect(calls).toEqual([]);
  });

  it('lets --data-dir pick the PID file of the studio named', async () => {
    const lead = join(dataDir, 'lead');
    const own = join(dataDir, 'own');
    record(lead, LEAD_PORT);
    record(own, TEST_PORT);
    const { exitCode } = await run(
      [command, '--data-dir', own],
      { ONART_URL: `http://localhost:${TEST_TEXT}` },
      lead,
    );
    expect(exitCode).toBe(0);
    expect(calls).toEqual([[command, '--port', String(TEST_PORT), '--data-dir', own]]);
  });

  it('refuses a ONART_URL and a --port that disagree', async () => {
    const { exitCode, json } = await run([command, '--port', '9500'], {
      ONART_URL: `http://127.0.0.1:${TEST_TEXT}`,
    });
    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { message: /9777.*9500/s } });
    expect(calls).toEqual([]);
  });

  it('refuses a ONART_URL that is not a local studio with a port', async () => {
    for (const ONART_URL of ['http://studio.example:9240', 'http://127.0.0.1', 'ftp://x', 'nope']) {
      const { exitCode } = await run([command], { ONART_URL });
      expect(exitCode, ONART_URL).toBe(1);
    }
    expect(calls).toEqual([]);
  });

  it('acts on a named port that no PID file records, in a data dir of its own', async () => {
    const { exitCode } = await run([command, '--port', String(TEST_PORT)]);
    if (command === 'up') {
      expect(exitCode).toBe(1);
      expect(calls).toEqual([]);
    } else {
      expect(exitCode).toBe(0);
      expect(calls).toEqual([[command, '--port', String(TEST_PORT), '--data-dir', dataDir]]);
    }
  });

  it('rejects a port outside 1..65535', async () => {
    const { exitCode } = await run([command, '--port', '70000']);
    expect(exitCode).toBe(1);
    expect(calls).toEqual([]);
  });
});

describe('onart up', () => {
  it('starts a studio of its own on a named port with an explicit --data-dir', async () => {
    const { exitCode } = await run([
      'up',
      '--open',
      '--port',
      String(TEST_PORT),
      '--data-dir',
      dataDir,
    ]);
    expect(exitCode).toBe(0);
    expect(calls).toEqual([['up', '--open', '--port', String(TEST_PORT), '--data-dir', dataDir]]);
  });

  it('refuses a port that is not the default one on the default data dir', async () => {
    const { exitCode, json } = await run(['up'], { ONART_URL: `http://127.0.0.1:${TEST_TEXT}` });
    expect(exitCode).toBe(1);
    expect(json).toMatchObject({
      error: { message: /second server on the default data dir/ },
    });
    expect(calls).toEqual([]);
  });

  it('accepts the default port with no PID file', async () => {
    const { exitCode } = await run(['up'], { ONART_URL: `http://127.0.0.1:${LEAD_TEXT}` });
    expect(exitCode).toBe(0);
    expect(calls).toEqual([['up', '--port', String(LEAD_PORT), '--data-dir', dataDir]]);
  });
});

describe('onart status: the studio it asks', () => {
  const STATUS: SystemStatus = {
    version: '0.0.0',
    startedAt: '2026-10-16T10:00:00.000Z',
    engine: { kind: 'comfy', state: 'stopped', model: null },
    queue: {
      paused: false,
      running: null,
      queued: 0,
      waitingGpu: 0,
      llm: [],
      loaded: [],
      warming: null,
      waitingModel: 0,
      spell: null,
      turns: [],
    },
    gpu: null,
    memory: null,
    disks: [],
  };

  it('asks the studio of the PID file in --data-dir', async () => {
    const url = await fakeStudio(rpc(200, STATUS));
    record(dataDir, Number(new URL(url).port));
    const other = join(dataDir, 'other');
    record(other, LEAD_PORT);
    const { exitCode } = await run(['status', '--data-dir', dataDir], {}, other);
    expect(exitCode).toBe(0);
    expect(seen[0]?.url).toBe('/rpc/system/status');
  });

  it('asks --port on 127.0.0.1', async () => {
    const url = await fakeStudio(rpc(200, STATUS));
    const { exitCode, stderr } = await run(['status', '--port', new URL(url).port]);
    expect(exitCode).toBe(0);
    expect(stderr).toContain(url);
  });

  it('refuses a ONART_URL and a --port that disagree', async () => {
    const { exitCode } = await run(['status', '--port', '9500'], {
      ONART_URL: `http://127.0.0.1:${TEST_TEXT}`,
    });
    expect(exitCode).toBe(1);
    expect(seen).toHaveLength(0);
  });
});
