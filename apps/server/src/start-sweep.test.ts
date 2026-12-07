import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { makeRemoveBuild } from '@onart/core';
import { registerSharingConfig, removeEngineBuild } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { sweepAtStart } from './start-sweep.ts';
import { listPlaces } from './storage-places.ts';

import type { StudioConfig } from './config.ts';
import type { PlaceSources } from './storage-places.ts';
import type { Logger } from 'pino';

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'server-start-sweep-'));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

const quiet = { info: () => undefined, warn: () => undefined } as unknown as Logger;

/**
 * The engines' root with the home in force, an aside build stopped half-way (marked, no record) and a folder he made (no mark).
 * With `sharing` the home in force is named by this config and the root lists it and another copy's config, which names the
 * marked build (and is deleted at once when `sharing.goneConfig`).
 */
const sweepWith = async (busy: boolean, sharing?: { readonly goneConfig: boolean }) => {
  const engines = join(base, 'engines');
  const folder = (name: string) => join(engines, name);
  for (const name of ['comfy', 'comfy-v1-abc12345', 'comfy-v2-his']) {
    mkdirSync(join(folder(name), '.venv'), { recursive: true });
    writeFileSync(join(folder(name), '.venv', 'pyvenv.cfg'), 'x');
  }
  writeFileSync(join(folder('comfy-v1-abc12345'), '.onart-work.json'), '{"engine":"comfy"}\n');
  if (sharing !== undefined) {
    const other = join(base, 'other-copy', 'config.json');
    mkdirSync(join(base, 'other-copy'));
    writeFileSync(other, JSON.stringify({ paths: { engine: folder('comfy-v1-abc12345') } }));
    writeFileSync(
      join(base, 'config.json'),
      JSON.stringify({ paths: { engine: folder('comfy') } }),
    );
    await registerSharingConfig(engines, other);
    await registerSharingConfig(engines, join(base, 'config.json'));
    if (sharing.goneConfig) rmSync(other);
  }
  const layout = {
    ...runtimeLayout(),
    engineHome: () => folder('comfy'),
    enginesDir: () => engines,
    scratch: () => ({
      tmp: join(base, 'scratch', 'tmp'),
      compileCache: join(base, 'scratch', 'cc'),
    }),
  };
  const config = await loadConfig({ dataDir: base, port: 0 }, layout);
  const sources: PlaceSources = {
    config: () => config,
    layout,
    stores: {
      projects: { list: () => [] },
      workspaces: { list: () => [] },
      projectActivity: { read: () => new Map() },
    } as unknown as PlaceSources['stores'],
    engineBusy: () => busy,
  };
  const places = () => listPlaces(sources);
  const removeBuild = makeRemoveBuild({
    places,
    remover: (path) => removeEngineBuild(resolve(path), layout.engineResources),
    count: { places: () => [], recount: () => undefined } as never,
  });
  await sweepAtStart({
    places,
    removeBuild,
    config: () => config,
    layout,
    engineBusy: () => busy,
    log: quiet,
  });
  return folder;
};

describe('the start sweep and an aside ComfyUI build stopped half-way', () => {
  it('removes the marked build while no install runs, and leaves the home in force and a folder with no mark', async () => {
    const folder = await sweepWith(false);

    expect(existsSync(folder('comfy-v1-abc12345'))).toBe(false);
    expect(existsSync(folder('comfy-v2-his'))).toBe(true);
    expect(existsSync(folder('comfy'))).toBe(true);
  });

  it('removes nothing while an install or update runs', async () => {
    const folder = await sweepWith(true);

    expect(existsSync(folder('comfy-v1-abc12345'))).toBe(true);
    expect(existsSync(folder('comfy-v2-his'))).toBe(true);
  });

  it('spares a build another copy’s listed config names, and takes it once that config is gone', async () => {
    const named = await sweepWith(false, { goneConfig: false });
    expect(existsSync(named('comfy-v1-abc12345'))).toBe(true);
    expect(existsSync(named('comfy'))).toBe(true);

    rmSync(base, { recursive: true, force: true, maxRetries: 5 });
    base = mkdtempSync(join(tmpdir(), 'server-start-sweep-'));
    const gone = await sweepWith(false, { goneConfig: true });
    expect(existsSync(gone('comfy-v1-abc12345'))).toBe(false);
    expect(existsSync(gone('comfy'))).toBe(true);
  });
});

describe('the start sweep and the pictures a crash left in a provider’s engine folder', () => {
  it('removes an orphan under a job’s name from every provider’s folder, a connection’s too, and leaves a named file, a picture of this run and the local engine’s folder', async () => {
    const orphan = 'job_0123456789_00001_.png';
    const ofThisRun = 'job_9876543210_00001_.png';
    const crashed = new Date('2020-01-01T00:00:00Z');
    const places = {
      fal: join(base, 'fal', 'output', 'onart'),
      connection: join(base, 'my-server', 'output', 'onart'),
      local: join(base, 'engine', 'output', 'onart'),
    };
    for (const place of Object.values(places)) {
      mkdirSync(place, { recursive: true });
      writeFileSync(join(place, orphan), 'x');
      utimesSync(join(place, orphan), crashed, crashed);
      writeFileSync(join(place, 'kept.png'), 'a file no job named');
    }
    writeFileSync(join(places.fal, ofThisRun), 'written after this process started');
    const layout = {
      ...runtimeLayout(),
      engineHome: () => join(base, 'engines', 'comfy'),
      enginesDir: () => join(base, 'engines'),
      scratch: () => ({
        tmp: join(base, 'scratch', 'tmp'),
        compileCache: join(base, 'scratch', 'cc'),
      }),
    };
    const config: StudioConfig = {
      ...(await loadConfig({ dataDir: base, port: 0 }, layout)),
      cloud: {
        connections: [
          {
            id: 'my-server',
            type: 'openai-compatible',
            address: 'http://127.0.0.1:9/v1',
            key: 'k',
            models: [],
          },
        ],
      },
    };

    await sweepAtStart({
      places: () => Promise.resolve([]),
      removeBuild: () => Promise.reject(new Error('no build is removed here')),
      config: () => config,
      layout,
      engineBusy: () => false,
      log: quiet,
    });

    expect(existsSync(join(places.fal, orphan))).toBe(false);
    expect(existsSync(join(places.connection, orphan))).toBe(false);
    expect(existsSync(join(places.fal, ofThisRun))).toBe(true);
    expect(existsSync(join(places.fal, 'kept.png'))).toBe(true);
    expect(existsSync(join(places.connection, 'kept.png'))).toBe(true);
    expect(existsSync(join(places.local, orphan))).toBe(true);
  });
});
