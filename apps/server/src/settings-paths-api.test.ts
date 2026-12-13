/**
 * `settings.set` for the `paths` section on a studio started on port 0
 * with its own data dir under `.cache/tmp`: keys not named kept, concurrent writes losing nothing,
 * a refusal for every folder the studio must not use (nothing written, nothing changed), and the
 * folders reaching their consumers at once — the model download root, the output-root policy and
 * the engine home. Nothing here writes to a model folder, the engine or a drive other than the temp folder.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { SettingsSetResultSchema } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { buildSettings } from './settings.ts';
import { noGpu } from './testing/no-gpu.ts';

import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';
import type { EventBus } from '@onart/core';
import type { Sandbox } from '@onart/infra/testing';

const TMP = tmpdir();

/** The test's own folder: the data dir and the folders the tests choose live inside it. */
let base: string;
let dataDir: string;
const apps: StudioApp[] = [];
let sandbox: Sandbox | undefined;

beforeEach(() => {
  mkdirSync(TMP, { recursive: true });
  base = mkdtempSync(join(TMP, 'server-paths-'));
  dataDir = join(base, 'data');
  mkdirSync(dataDir);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  await sandbox?.cleanup();
  sandbox = undefined;
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

const configPath = (): string => join(dataDir, 'config.json');
const configText = (): string | undefined =>
  existsSync(configPath()) ? readFileSync(configPath(), 'utf8') : undefined;
const configFile = (): Record<string, unknown> =>
  JSON.parse(configText() ?? '{}') as Record<string, unknown>;

const writeConfig = (content: object): void => {
  writeFileSync(configPath(), JSON.stringify(content));
};

const start = async (configJson?: object) => {
  if (configJson) {
    writeConfig(configJson);
  }
  const app = createApp(await loadConfig({ dataDir, port: 0 }), { gpu: noGpu });
  apps.push(app);
  const studio = await app.start();
  return { studio, client: clientFor(studio.url) };
};

/** Three folders that are good places and lie in none of one another. */
const GOOD = (): { models: string; gallery: string; engine: string } => ({
  models: join(base, 'models'),
  gallery: join(base, 'gallery'),
  engine: join(base, 'engines', 'comfy'),
});

describe('settings.set paths: kept keys, concurrency', () => {
  it('answers the stored folders', async () => {
    const { client } = await start();
    const folders = GOOD();

    const result = SettingsSetResultSchema.parse(
      await client.settings.set({
        llm: { model: 'm' },
        network: { allowedHosts: ['pc.ts.net'] },
        paths: folders,
      }),
    );

    expect(result.paths).toEqual(folders);
    expect((await client.settings.get()).paths).toEqual(folders);
    expect(configFile().paths).toEqual(folders);
    // a call that names nothing writes nothing
    const written = configFile();
    await client.settings.set({});
    expect(configFile()).toEqual(written);
  });

  it('keeps every key it was not given, in the file and in force, and forgets on an empty value', async () => {
    const folders = GOOD();
    const { client } = await start({
      ports: { engine: 9355 },
      queue: { idleFreeMinutes: 7, idleStopMinutes: 20 },
      modelDirs: [join(base, 'extra')],
      paths: { models: folders.models },
    });

    await client.settings.set({ paths: { gallery: folders.gallery } });
    expect(configFile()).toEqual({
      version: 1,
      ports: { engine: 9355 },
      queue: { idleFreeMinutes: 7, idleStopMinutes: 20 },
      modelDirs: [join(base, 'extra')],
      paths: { models: folders.models, gallery: folders.gallery },
    });

    const forgotten = await client.settings.set({ paths: { models: '' } });
    expect(forgotten.paths).toEqual({ gallery: folders.gallery });
    expect(configFile().paths).toEqual({ gallery: folders.gallery });
  });

  it('loses nothing when many writes arrive at once', async () => {
    const folders = GOOD();
    const { client } = await start({ queue: { idleFreeMinutes: 3, idleStopMinutes: 9 } });

    const results = await Promise.all([
      client.settings.set({ llm: { monthlyLimit: 5 } }),
      client.settings.set({ paths: { models: folders.models } }),
      client.settings.set({ llm: { temperature: 0.9 } }),
      client.settings.set({ paths: { gallery: folders.gallery } }),
      client.settings.set({ network: { allowedHosts: ['pc.ts.net'] } }),
      client.settings.set({ paths: { engine: folders.engine } }),
      // the key is the server's own, so it goes with its address: two writes would give it to whichever server is in use first
      client.settings.set({ llm: { baseUrl: 'http://localhost:1234/v1', apiKey: 'sk-1' } }),
      client.settings.set({ history: { depth: 100 } }),
    ]);

    expect(results).toHaveLength(8);
    expect(configFile()).toEqual({
      version: 1,
      queue: { idleFreeMinutes: 3, idleStopMinutes: 9 },
      allowedHosts: ['pc.ts.net'],
      llm: {
        temperature: 0.9,
        monthlyLimit: 5,
        servers: [{ id: 'llm-1', address: 'http://localhost:1234/v1', key: 'sk-1' }],
        active: 'llm-1',
        serversMade: 1,
      },
      history: { depth: 100 },
      paths: folders,
    });
    expect(readdirSync(dataDir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
    // the live settings agree with the file
    expect(await client.settings.get()).toMatchObject({
      llm: { baseUrl: 'http://localhost:1234/v1', temperature: 0.9, apiKeySet: true },
      network: { allowedHosts: ['pc.ts.net'] },
      paths: folders,
    });
  });
});

describe('settings.set paths: refusals', () => {
  it('hands a refused folder to the client as a typed INVALID_INPUT, and writes and changes nothing', async () => {
    const { client } = await start();
    const before = configText();
    const settings = await client.settings.get();

    const error = await refusalOf(
      client.settings.set({ llm: { model: 'x' }, paths: { gallery: 'C:\\g' } }),
    );

    expect(error.code).toBe('INVALID_INPUT');
    expect(error.data).toEqual({ key: 'paths.gallery', reason: 'system-drive' });
    expect(configText()).toBe(before);
    expect(readdirSync(dataDir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
    // nothing of the call was applied, and the next call is not blocked by it
    expect(await client.settings.get()).toEqual(settings);
    expect((await client.settings.set({ llm: { model: 'y' } })).llm.model).toBe('y');
  });

  it('refuses a change whose whole config would be invalid, and changes nothing', async () => {
    const { client } = await start();
    // someone edited the file by hand while the studio runs
    writeConfig({ queue: { idleFreeMinutes: 10, idleStopMinutes: 5 } });
    const before = configText();
    const error = await refusalOf(client.settings.set({ llm: { model: 'x' } }));
    expect(error.code).toBe('INVALID_INPUT');
    expect(error.message).toMatch(/idleStopMinutes/);
    expect(configText()).toBe(before);
    expect((await client.settings.get()).llm.model).toBeUndefined();
  });

  it('does not judge a key that is being forgotten, nor one that was not named', async () => {
    // a hand-edited file may hold a folder the policy would refuse today; editing another key works
    const { client } = await start({ paths: { models: 'C:\\Old' } });
    expect((await client.settings.set({ llm: { model: 'm' } })).paths).toEqual({
      models: 'C:\\Old',
    });
    expect((await client.settings.set({ paths: { models: '' } })).paths).toEqual({});
  });
});

describe('settings.set paths: the consumers', () => {
  it('feeds the output-root policy at once: a project cannot be added inside the models folder or the configured engine home', async () => {
    const folders = GOOD();
    const { client } = await start();
    const add = (slug: string, root: string) =>
      client.projects.add({ slug, outputRoot: root, name: slug });

    await add('before', join(folders.models, 'p'));
    await client.settings.set({ paths: { models: folders.models, engine: folders.engine } });

    const inModels = await refusalOf(add('in-models', join(folders.models, 'q')));
    expect(inModels.code).toBe('INVALID_INPUT');
    expect(inModels.message).toMatch(/a model folder/);
    const inEngine = await refusalOf(add('in-engine', join(folders.engine, 'q')));
    expect(inEngine.message).toMatch(/engine's folder/);
    await add('elsewhere', join(folders.gallery, 'q'));
  });
});

describe('settings.get pathsInForce', () => {
  it('answers the defaults, then the folders in force, the engines root among them', async () => {
    const { client } = await start();
    // a studio with no engine path takes its own data folder's engines, never the repo's real ones
    const engine = join(dataDir, 'engines');
    expect(engine).not.toBe(dirname(runtimeLayout().engineHome(dataDir)));
    // unset, the models folder in force is the app's own
    expect((await client.settings.get()).pathsInForce).toEqual({
      engine,
      models: join(dataDir, 'models'),
      gallery: join(dataDir, 'projects'),
    });

    const folders = GOOD();
    await client.settings.set({ paths: folders });
    const after = await client.settings.get();
    expect(after.pathsInForce).toEqual({
      engine: dirname(folders.engine),
      models: folders.models,
      gallery: folders.gallery,
    });
    expect(after.paths).toEqual(folders);
  });
});

describe('settings.set paths.engine moves the engine slot live', () => {
  it('refuses the move while a job runs, writes nothing, and once idle stores it and tells the slot', async () => {
    const settings = buildSettings(
      await loadConfig({ dataDir, port: 0 }),
      { publish: vi.fn() } as unknown as EventBus,
      { layout: runtimeLayout() },
    );
    let busy: string | undefined = 'a job runs';
    const changed = vi.fn(() => Promise.resolve());
    settings.bindEngine({ busy: () => busy, changed });
    const { engine } = GOOD();

    await expect(settings.set({ paths: { engine } })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { key: 'paths.engine', reason: 'busy' },
    });
    expect(configText()).toBeUndefined();
    expect(changed).not.toHaveBeenCalled();
    // a change that leaves the engine folder alone is not held up
    await settings.set({ llm: { model: 'm' } });
    expect(changed).not.toHaveBeenCalled();

    busy = undefined;
    await settings.set({ paths: { engine } });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(settings.pathsInForce().engine).toBe(dirname(engine));
    expect(configFile().paths).toEqual({ engine });
  });
});
