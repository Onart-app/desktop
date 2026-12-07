import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { writeFakeEngineHome } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { memoryRig } from './testing/memory-rig.ts';
import { clientFor } from './testing/studio-world.ts';

import type { StudioEvent } from '@onart/contracts';
import type { StudioApp } from './create-app.ts';

let dataDir: string;
let app: StudioApp | undefined;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-absence-'));
});
afterEach(async () => {
  await app?.stop();
  app = undefined;
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

describe('the memory status names the holders of the card', () => {
  it('lists the other programs with what they hold, as the room does', async () => {
    const { card, gpu, engines } = memoryRig();
    card.foreign = [
      { pid: 7, name: 'blender.exe' },
      { pid: 9, name: 'chrome.exe' },
    ];
    app = createApp(await loadConfig({ dataDir, port: 0 }), { engines, gpu });
    const lead = clientFor((await app.start()).url);

    const status = await lead.memory.status({});

    // 24 576 MB on the card, 22 000 free: the 2 576 MB gone are the other programs'
    expect(status.gpu?.holders).toEqual([
      { who: 'others', mb: 2576, names: ['blender.exe', 'chrome.exe'] },
    ]);
  });
});

describe('the memory status names why there is no engine to start', () => {
  it('reads the environment’s state as it moves, and announces each change of the reason', async () => {
    const { gpu, engines } = memoryRig();
    // an installed engine of the test's own: the checkout's engine folder is whatever this machine holds
    const home = join(dataDir, 'engine-home');
    await writeFakeEngineHome(home);
    const layout = { ...runtimeLayout(), engineHome: () => home };
    app = createApp(await loadConfig({ dataDir, port: 0 }, layout), { engines, gpu, layout });
    const studio = await app.start();
    const lead = clientFor(studio.url);
    const absent = async () => (await lead.memory.status({})).engine?.absent ?? null;
    // the engine of this checkout is installed: there is nothing to say yet
    expect(await absent()).toBeNull();

    studio.events.publish({ type: 'environment.status', data: { state: 'not-installed' } });
    expect(await absent()).toBe('not-installed');
    studio.events.publish({
      type: 'environment.status',
      data: { state: 'installing', step: 'uv', index: 2, total: 9, label: 'Packages' },
    });
    expect(await absent()).toBe('installing');
    studio.events.publish({
      type: 'environment.status',
      data: { state: 'installed', version: 'v0.40.0', lock: 'a'.repeat(64) },
    });
    expect(await absent()).toBeNull();
    // the window hears the change: the status of the event carries the reason too (the event is live only, never stored)
    const heard: StudioEvent[] = [];
    studio.events.subscribe((event) => heard.push(event));
    studio.events.publish({
      type: 'environment.status',
      data: { state: 'failed', reason: 'the download stopped' },
    });
    const last = heard.findLast((event) => event.type === 'memory.changed');
    expect(last?.type === 'memory.changed' ? last.data.status.engine?.absent : undefined).toBe(
      'failed',
    );
    // a failed sync that left the install record stands over an engine that works: nothing keeps it from starting
    studio.events.publish({
      type: 'environment.status',
      data: { state: 'failed', reason: 'refused', version: 'v0.40.0', retry: 'sync' },
    });
    expect(await absent()).toBeNull();
  });
});

describe('the memory status names the holders of the RAM', () => {
  it('counts the studio’s own processes from the process table, the others’ beside them, and ends the reader when the studio stops', async () => {
    let stops = 0;
    const sample = (pid: number, parentPid: number, name: string, privateMb: number) => ({
      pid,
      parentPid,
      name,
      privateMb,
      startedAt: '2026-10-24T09:00:00.000Z',
    });
    const reading = {
      at: '2026-10-24T10:00:00.000Z',
      samples: [
        sample(100, 1, 'node.exe', 450),
        sample(200, 100, 'python.exe', 300),
        sample(900, 1, 'chrome.exe', 20_000),
      ],
      roots: [{ pid: 100, startedAt: null }],
    };
    const { gpu, engines } = memoryRig();
    app = createApp(await loadConfig({ dataDir, port: 0 }), {
      engines,
      gpu,
      // 40 GB of the 64 are used
      memory: { read: () => ({ totalMb: 65_536, freeMb: 25_536 }) },
      processes: () => ({
        read: () => reading,
        stop: () => {
          stops += 1;
        },
      }),
    });
    const lead = clientFor((await app.start()).url);

    const { ram } = await lead.memory.status({});

    expect(ram).toMatchObject({
      onartMb: 750,
      modelsMb: 0,
      othersMb: 39_250,
      oursFrom: 'processes',
      processes: [
        { pid: 100, name: 'node.exe', mb: 450 },
        { pid: 200, name: 'python.exe', mb: 300 },
      ],
      holders: [
        { who: 'ours', mb: 750 },
        { who: 'others', mb: 39_250, names: ['chrome.exe'] },
      ],
    });
    expect(stops).toBe(0);

    await app.stop();
    app = undefined;

    expect(stops).toBe(1);
  });
});
