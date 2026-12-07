import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { appError, fakeStudio, gen, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';

import type { RunLauncher } from './launcher-process.ts';

afterEach(stopFakeStudio);

// a studio off the default port names its data folder, as `up` and `down` ask
let dataDir: string;
beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'cli-restart-'));
});
afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

const queue = (running: string | null) => ({
  paused: false,
  running,
  queued: 0,
  waitingGpu: 0,
  llm: [],
  loaded: [],
  warming: null,
  waitingModel: 0,
  spell: null,
  turns: [],
});

const status = (running: string | null) => ({
  version: '0.0.0',
  startedAt: '2026-10-16T10:00:00.000Z',
  engine: { kind: 'comfy', state: 'stopped', model: null },
  queue: queue(running),
  gpu: null,
  memory: { totalMb: 65_536, freeMb: 24_000 },
  disks: [],
});

const launcher = () => {
  const calls: (readonly string[])[] = [];
  const run: RunLauncher = (args) => {
    calls.push(args);
    return Promise.resolve({ exitCode: 0, stdout: '{"state":"running"}\n', stderr: '' });
  };
  return { calls, run };
};

describe('onart restart back', () => {
  it('stops nothing while a job runs or a download streams', async () => {
    const { calls, run } = launcher();
    const busy = await fakeStudio(
      studioRoutes({
        '/rpc/system/status': () => status('job_0123456789'),
        '/rpc/models/downloads': () => ({ downloads: [] }),
      }),
    );
    const job = await gen(['restart', '--data-dir', dataDir], { ONART_URL: busy }, run);
    expect(job).toMatchObject({ exitCode: 1, json: { error: { code: 'CONFLICT' } } });
    await stopFakeStudio();
    const streaming = await fakeStudio(
      studioRoutes({
        '/rpc/system/status': () => status(null),
        '/rpc/models/downloads': () => ({
          downloads: [
            {
              name: 'x',
              state: 'downloading',
              catalog: 'llm',
              repo: 'a/b',
              path: 'c.gguf',
              bytes: 1,
              total: 2,
            },
          ],
        }),
      }),
    );
    const download = await gen(
      ['restart', 'back', '--data-dir', dataDir],
      { ONART_URL: streaming },
      run,
    );
    expect(JSON.stringify(download.json)).toContain('download');
    expect(calls).toEqual([]);
  });

  it('stops and starts an idle studio, and only starts one that does not run', async () => {
    const { calls, run } = launcher();
    const idle = await fakeStudio(
      studioRoutes({
        '/rpc/system/status': () => status(null),
        '/rpc/models/downloads': () => ({ downloads: [] }),
      }),
    );
    const port = new URL(idle).port;
    const done = await gen(['restart', '--data-dir', dataDir], { ONART_URL: idle }, run);
    expect(done).toMatchObject({ exitCode: 0, json: { restarted: 'back' } });
    expect(calls).toEqual([
      ['down', '--port', port, '--data-dir', dataDir],
      ['up', '--port', port, '--data-dir', dataDir],
    ]);
    await stopFakeStudio();
    calls.length = 0;
    const closed = await gen(
      ['restart', '--data-dir', dataDir],
      { ONART_URL: `http://127.0.0.1:${port}` },
      run,
    );
    expect(closed.exitCode).toBe(0);
    expect(calls).toEqual([['up', '--port', port, '--data-dir', dataDir]]);
  });
});

describe('onart restart engine', () => {
  it('says what it did when an engine stopped is not started again, and what was stopped when the start fails', async () => {
    const stub = await fakeStudio(
      studioRoutes({
        '/rpc/system/stopEngine': () => ({ stopped: ['stub'] }),
        '/rpc/system/startEngine': () => ({ started: [] }),
      }),
    );
    const left = await gen(['restart', 'engine'], { ONART_URL: stub });
    expect(left).toMatchObject({ exitCode: 0, json: { stopped: ['stub'], started: [] } });
    expect(left.json.note).toEqual(expect.stringContaining('stub'));
    await stopFakeStudio();
    const broken = await fakeStudio(
      studioRoutes({
        '/rpc/system/stopEngine': () => ({ stopped: ['comfy'] }),
        '/rpc/system/startEngine': () => appError('ENGINE_UNAVAILABLE', 503, 'not installed'),
      }),
    );
    const failed = await gen(['restart', 'engine'], { ONART_URL: broken });
    expect(failed.json).toMatchObject({
      error: { code: 'ENGINE_UNAVAILABLE', details: { stopped: ['comfy'] } },
    });
  });
});
