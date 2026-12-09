/**
 * The engines' root: «Рушій» names the folder that holds ComfyUI's home and llama.cpp's, `paths.engine` keeps naming ComfyUI's home,
 * and a folder picked on the row is resolved to a home inside it. Studios on port 0 with their own data dir and engines in a temp
 * folder; the user's `engines` folder is never read.
 */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FoldersStatusSchema } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { makeFakeFolderMeter } from '@onart/core/testing';
import { writeFakeEngineHome } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { noGpu } from './testing/no-gpu.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';
import { testDriveRoot } from './testing/test-drive.ts';

import type { StudioApp } from './create-app.ts';

let base: string;
let dataDir: string;
let layoutDir: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  base = mkdtempSync(join(tmpdir(), 'server-engines-root-'));
  dataDir = join(base, 'data');
  layoutDir = join(base, 'layout-engines');
  mkdirSync(dataDir);
  mkdirSync(layoutDir);
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

/** A stand-in `llama-server.exe` in `<root>\llama`. */
const putLlama = (root: string): void => {
  mkdirSync(join(root, 'llama'), { recursive: true });
  writeFileSync(join(root, 'llama', 'llama-server.exe'), '1');
};

/** A studio whose `config.json` names `engine` as ComfyUI's home (or none), the layout's engines folder being `layoutDir`. */
const start = async (engine?: string, folderMeter = makeFakeFolderMeter({}, 7_000)) => {
  if (engine !== undefined) {
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify({ paths: { engine } }));
  }
  const layout = {
    ...runtimeLayout(),
    engineHome: () => join(layoutDir, 'comfy'),
    enginesDir: () => layoutDir,
  };
  const app = createApp(await loadConfig({ dataDir, port: 0 }, layout), {
    gpu: noGpu,
    layout,
    folderMeter,
  });
  apps.push(app);
  const studio = await app.start();
  const client = clientFor(studio.url);
  const storedEngine = (): string | undefined =>
    (
      JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf8')) as {
        paths?: { engine?: string };
      }
    ).paths?.engine;
  const llama = async () => (await client.environment.status()).llama?.state;
  return { client, folderMeter, storedEngine, llama };
};

describe('the engines root', () => {
  it('names the root of ComfyUI’s home in the folders and weighs it, paths.engine still naming the home', async () => {
    const root = join(base, 'engines');
    const meter = makeFakeFolderMeter({}, 7_000);
    meter.setBytes(root, 9_000);
    const { client } = await start(join(root, 'comfy-v0.44.2'), meter);

    const settings = await client.settings.get();
    expect(settings.paths.engine).toBe(join(root, 'comfy-v0.44.2'));
    expect(settings.pathsInForce.engine).toBe(root);
    await waitFor(async () => (await client.settings.folders()).engine.bytes === 9_000, 'the size');
    expect(FoldersStatusSchema.parse(await client.settings.folders()).engine).toMatchObject({
      path: root,
      free: 7_000,
    });
  });

  it('resolves a root picked on the row to the home the studio runs from, else the newest with a record, else <root>\\comfy', async () => {
    const root = join(base, 'engines');
    const older = join(root, 'comfy-v0.44.2');
    const newer = join(root, 'comfy-v0.45.0');
    await writeFakeEngineHome(older);
    await writeFakeEngineHome(newer);
    utimesSync(join(older, 'install.json'), 1_000, 1_000);
    const { client, storedEngine } = await start();

    await client.settings.set({ paths: { engine: root } });
    expect(storedEngine()).toBe(newer);
    // the home in force stays when it lies in the root picked again
    await client.settings.set({ paths: { engine: older } });
    await client.settings.set({ paths: { engine: root } });
    expect(storedEngine()).toBe(older);
    // a root where nothing is installed yet gets the plain home
    const empty = join(base, 'fresh');
    await client.settings.set({ paths: { engine: empty } });
    expect(storedEngine()).toBe(join(empty, 'comfy'));
    expect((await client.settings.get()).pathsInForce.engine).toBe(empty);
  });

  it('finds the engines of a root moved by hand, whose records still name the old folder', async () => {
    const old = join(base, 'old-engines');
    await writeFakeEngineHome(join(old, 'comfy'));
    await writeFakeEngineHome(join(old, 'comfy-v0.45.0'));
    utimesSync(join(old, 'comfy', 'install.json'), 1_000, 1_000);
    putLlama(old);
    const moved = join(base, 'moved-engines');
    renameSync(old, moved);
    const { client, storedEngine, llama } = await start();

    await client.settings.set({ paths: { engine: moved } });
    expect(storedEngine()).toBe(join(moved, 'comfy-v0.45.0'));
    expect((await client.settings.get()).pathsInForce.engine).toBe(moved);
    expect(await llama()).toBe('supplied');
  });

  it('puts back the home it was on an undo, never re-resolving it into a root', async () => {
    const root = join(base, 'engines');
    const newer = join(root, 'comfy-v0.45.0');
    await writeFakeEngineHome(newer);
    // a home of another name with nothing installed yet: picked fresh it would read as a root
    const own = join(base, 'MyComfy');
    mkdirSync(own);
    const { client, storedEngine } = await start(own);

    await client.settings.set({ paths: { engine: root } });
    expect(storedEngine()).toBe(newer);
    await client.settings.set({ paths: { engine: own } });
    expect(storedEngine()).toBe(own);
    // and the redo the same way
    await client.settings.set({ paths: { engine: newer } });
    expect(storedEngine()).toBe(newer);
  });

  it('reads llama.cpp from the root in force at each call, with no restart', async () => {
    const first = join(base, 'first');
    const second = join(base, 'second');
    putLlama(first);
    const { client, llama } = await start(join(first, 'comfy'));
    expect(await llama()).toBe('supplied');

    await client.settings.set({ paths: { engine: second } });
    expect(await llama()).toBe('not-supplied');
    putLlama(second);
    expect(await llama()).toBe('supplied');
  });

  it('keeps a home of another name as it is: the row names it, and llama.cpp stays in the layout’s folder', async () => {
    const own = join(base, 'MyComfy');
    await writeFakeEngineHome(own);
    putLlama(layoutDir);
    putLlama(base);
    const { client, llama } = await start(own);

    expect((await client.settings.get()).pathsInForce.engine).toBe(own);
    expect(await llama()).toBe('supplied');
    // a picked folder holding a record is the home itself, whatever its name
    await client.settings.set({ paths: { engine: own } });
    expect((await client.settings.get()).paths.engine).toBe(own);
  });

  it('refuses a root that is a whole drive or holds the studio’s other folders, walking nothing', async () => {
    const { client, storedEngine } = await start();

    const drive = await refusalOf(client.settings.set({ paths: { engine: testDriveRoot() } }));
    expect(drive.data).toMatchObject({ key: 'paths.engine', reason: 'drive-root' });
    // `base` holds the data folder: its home `base\comfy` would make it the engines' root
    const holds = await refusalOf(client.settings.set({ paths: { engine: base } }));
    expect(holds.data).toMatchObject({ key: 'paths.engine', reason: 'holds' });
    expect(storedEngine).toThrow();
  });
});
