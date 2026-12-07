import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLIENT_HEADER, SystemStatusSchema } from '@onart/contracts';
import { isDefinedError, safe } from '@orpc/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { dataKeyOf } from './data-key.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { noGpu } from './testing/no-gpu.ts';
import { clientFor } from './testing/studio-world.ts';

import type { RunningStudio, StudioApp } from './create-app.ts';

/** The version `/health` reports: the server package's own, which a release changes. */
const SERVER_VERSION = (
  JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as {
    version: string;
  }
).version;

interface RawResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** A request with a hand-set Host header, which fetch does not allow. */
const raw = (
  port: number,
  path: string,
  options: { method?: string; headers?: Record<string, string> } = {},
): Promise<RawResponse> =>
  new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers: options.headers },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => (body += chunk));
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
        });
      },
    );
    req.on('error', reject);
    req.end(options.method === 'POST' ? '{}' : undefined);
  });

let dataDir: string;
const apps: StudioApp[] = [];

const startStudio = async (port = 0): Promise<RunningStudio> => {
  const app = createApp(await loadConfig({ dataDir, port }), { gpu: noGpu });
  apps.push(app);
  return app.start();
};

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

describe('createApp', () => {
  it('listens on 127.0.0.1 only and answers /health without the client header', async () => {
    const studio = await startStudio();
    expect(studio.host).toBe('127.0.0.1');

    const response = await fetch(`${studio.url}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true,
      version: SERVER_VERSION,
      build: 'dev',
      pid: process.pid,
    });
  });

  it('refuses a foreign Host, a loopback Host with the wrong port or none, even on /health; answers localhost with the port', async () => {
    const { port } = await startStudio();

    for (const host of [`evil.example:${String(port)}`, '127.0.0.1:1', '127.0.0.1', 'localhost']) {
      const response = await raw(port, '/health', { headers: { host } });
      expect(response.status, host).toBe(400);
      expect(JSON.parse(response.body), host).toMatchObject({ code: 'INVALID_INPUT' });
    }
    const local = await raw(port, '/health', { headers: { host: `localhost:${String(port)}` } });
    expect(local.status).toBe(200);
  });

  it('refuses /rpc and /api calls without the client header and answers no CORS', async () => {
    const { port } = await startStudio();
    const origin = { origin: 'https://evil.example', 'content-type': 'application/json' };

    for (const path of ['/rpc/system/status', '/api/system/status']) {
      const response = await raw(port, path, { method: 'POST', headers: origin });
      expect(response.status).toBe(400);
      expect(response.body).toContain(CLIENT_HEADER);
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    }
    const read = await raw(port, '/rpc/system/status');
    expect(read.status).toBe(400);
    expect(read.body).toContain(CLIENT_HEADER);

    const preflight = await raw(port, '/rpc/system/status', { method: 'OPTIONS', headers: origin });
    expect(preflight.status).toBe(400);
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers system.status and system.health through the typed oRPC client', async () => {
    const studio = await startStudio();
    const client = clientFor(studio.url);

    const status = await client.system.status();
    expect(SystemStatusSchema.parse(status)).toEqual(status);
    expect(status.engine.state).toBe('stopped');
    expect(status.gpu).toBeNull();
    expect(status.disks.some((disk) => disk.holds.includes('data'))).toBe(true);
    expect(await client.system.health()).toEqual({
      ok: true,
      version: SERVER_VERSION,
      build: 'dev',
      dataKey: dataKeyOf(dataDir),
      pid: process.pid,
    });
    const bad = await safe(client.jobs.get({ id: 'nope' as never }));
    expect(isDefinedError(bad.error) && bad.error.code).toBe('INVALID_INPUT');
  });

  it('answers system.shutdown, then stops the listener and calls onShutdown', async () => {
    let shutDown!: () => void;
    const done = new Promise<void>((resolve) => {
      shutDown = resolve;
    });
    const app = createApp(await loadConfig({ dataDir, port: 0 }), {
      onShutdown: shutDown,
      gpu: noGpu,
    });
    apps.push(app);
    const studio = await app.start();

    expect(await clientFor(studio.url).system.shutdown()).toEqual({
      stopping: true,
      pid: process.pid,
    });
    await done;
    await expect(fetch(`${studio.url}/health`)).rejects.toThrow();
  });

  it('makes way for another copy at rest: the studio says stopping with the reason', async () => {
    const studio = await startStudio();
    const client = clientFor(studio.url);

    expect(await client.system.shutdown({ reason: 'other-copy' })).toMatchObject({
      stopping: true,
    });
    expect((await client.update.status()).act).toEqual({ state: 'stopping', reason: 'other-copy' });
  });

  it('ends every interval its stop starts (the idle-connection sweep) before the stop answers', async () => {
    const app = createApp(await loadConfig({ dataDir, port: 0 }), { gpu: noGpu });
    apps.push(app);
    await app.start();
    const started = vi.spyOn(globalThis, 'setInterval');
    const cleared = vi.spyOn(globalThis, 'clearInterval');
    try {
      await app.stop();
      const open = started.mock.results.map((result) => result.value as unknown);
      const ended = cleared.mock.calls.map(([handle]) => handle as unknown);
      expect(open.length).toBeGreaterThan(0);
      expect(open.filter((handle) => !ended.includes(handle))).toEqual([]);
    } finally {
      started.mockRestore();
      cleared.mockRestore();
    }
  });

  it('ends the reads its start began before the database closes: a stop right after the start loses no rejection', async () => {
    const lost: unknown[] = [];
    const note = (reason: unknown): void => {
      lost.push(reason);
    };
    process.on('unhandledRejection', note);
    try {
      const layout = { ...runtimeLayout(), engineHome: (dir: string) => join(dir, 'no-engine') };
      const app = createApp(await loadConfig({ dataDir, port: 0 }, layout), { gpu: noGpu, layout });
      apps.push(app);
      await app.start();
      await app.stop();
      // a read that outlived the stop settles on the next turns of the loop, onto a closed database
      for (let turn = 0; turn < 20; turn += 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      expect(lost).toEqual([]);
    } finally {
      process.off('unhandledRejection', note);
    }
  });

  it('applies migrations once: a restart on the same data dir applies none', async () => {
    const first = createApp(await loadConfig({ dataDir, port: 0 }), { gpu: noGpu });
    expect((await first.start()).migrationsApplied).not.toEqual([]);
    await first.stop();

    const second = await startStudio();
    expect(second.migrationsApplied).toEqual([]);
  });

  it('logs JSON lines with a module per child logger into <data-dir>/logs/studio.log', async () => {
    const studio = await startStudio();
    await raw(studio.port, '/health', { headers: { host: 'evil.example' } });

    const lines = readFileSync(studio.logFile, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines).toContainEqual(
      expect.objectContaining({ module: 'server', msg: 'studio started' }),
    );
    expect(lines).toContainEqual(expect.objectContaining({ module: 'http', host: 'evil.example' }));
    expect(lines[0]).toMatchObject({ level: 'info', time: expect.stringMatching(/Z$/) as unknown });
  });
});
