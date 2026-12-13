/**
 * Moving the engine home is a reinstall on studios started on port 0 with their own data dir and
 * two sandbox homes under the temp dir. `paths.engine` changes through `settings.set`, live: the engine slot and the
 * environment read the new home at once, as a next start does —
 * "not installed" there — and the old home is never read, written or deleted. The installer runs over infra's
 * fake machine: no git, uv, Python or torch ever starts, and `engines/comfy` (the user's live
 * engine) is never touched.
 */
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { TEMPLATE_OBJECT_INFO } from '@onart/comfy-template';
import { HARDWARE_CLASSES, fakeHardwareProbe } from '@onart/core/testing';
import { makeEntryStore, makeTemplateIndexSource } from '@onart/infra';
import { fakeFetch, makeFakeMachine, makeFakePypi, makeSandbox } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { waitFor } from '@onart/contracts/testing';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { startFakeHf } from './testing/fake-hf.ts';
import { noGpu } from './testing/no-gpu.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';
import { fakeHub } from './testing/template-index.ts';

import type { StudioApp } from './create-app.ts';
import type { FakeHf } from './testing/fake-hf.ts';
import type { HardwareDoor } from './hardware.ts';
import type { ApiContract } from '@onart/contracts';
import type { FakeMachineOptions, Sandbox } from '@onart/infra/testing';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

const GIB = 1024 ** 3;

let dataDir: string;
let oldBox: Sandbox;
let newBox: Sandbox;
/** The homes the tests move between: named like ComfyUI's own, so a folder set as `paths.engine` is the home itself and no root. */
const oldHome = (): string => join(oldBox.root, 'comfy');
const newHome = (): string => join(newBox.root, 'comfy');
const apps: StudioApp[] = [];
const fakes: FakeHf[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-engine-move-'));
  oldBox = makeSandbox();
  newBox = makeSandbox();
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  await oldBox.cleanup();
  await newBox.cleanup();
});

/** Every file under `folder` as relative path → size, mtime and sha256: what "untouched" means. */
const snapshot = (folder: string): Record<string, string> => {
  const files: Record<string, string> = {};
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else {
        const stat = statSync(path);
        const sha = createHash('sha256').update(readFileSync(path)).digest('hex');
        files[relative(folder, path)] = `${String(stat.size)} ${String(stat.mtimeMs)} ${sha}`;
      }
    }
  };
  walk(folder);
  return files;
};

/** `value` as it is spelled inside JSON text (backslashes doubled). */
const asJson = (value: string): string => JSON.stringify(value).slice(1, -1);

/** The studio of the data dir with `paths.engine` as the config file has it; the installer talks to a fake machine for `home`. */
const startStudio = async (
  home: Sandbox,
  machineOptions?: FakeMachineOptions,
  ownsEngineHome?: boolean,
  more: {
    /** The hardware reader the studio gets. */
    hardware?: HardwareDoor;
    /** The app's own engines folder, when it is not the sandbox root the home lies in. */
    enginesDir?: string;
  } = {},
) => {
  const { hardware, enginesDir } = more;
  const machine = makeFakeMachine(machineOptions);
  const layout = {
    ...runtimeLayout(),
    ...(ownsEngineHome === undefined ? {} : { ownsEngineHome }),
    // never read when `paths.engine` is honoured
    engineHome: () => join(dataDir, 'unused-default-home'),
    engineResources: home.resources,
    enginesDir: () => enginesDir ?? home.root,
  };
  const app = createApp(await loadConfig({ dataDir, port: 0 }, layout), {
    gpu: noGpu,
    layout,
    hardware,
    installer: {
      run: machine.run,
      uvCacheDir: home.uvCache,
      userHome: home.userHome,
      freeSpace: () => 500 * GIB,
      processAlive: () => false,
      env: { Path: 'C:\\Windows' },
    },
    // the engine's archives come through the studio's download chain
    models: { downloader: { fetch: fakeFetch(), maxAttempts: 1, retryBaseMs: 1 } },
  });
  apps.push(app);
  const studio = await app.start();
  const client: Client = clientFor(studio.url);
  return { app, client, machine };
};

const writeConfig = (content: object): void => {
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify(content));
};

const installAndWait = async (client: Client): Promise<void> => {
  await client.environment.install();
  await waitFor(
    async () => (await client.environment.status()).state === 'installed',
    'the environment to be installed',
  );
};

describe('moving the engine home (paths.engine)', () => {
  it('reads the node list of the folder in force at the next catalog read, with no restart', async () => {
    writeConfig({ paths: { engine: oldHome() } });
    const asked: string[] = [];
    let indexAsked = false;
    const pypi = makeFakePypi();
    const hub = fakeHub();
    // the catalog's hub reads (the LoRA and model lists) go to a Hugging Face of this PC
    const hf = await startFakeHf({ repos: [], lists: {} });
    fakes.push(hf);
    const layout = { ...runtimeLayout(), engineHome: () => oldHome() };
    const app = createApp(await loadConfig({ dataDir, port: 0 }, layout), {
      gpu: noGpu,
      layout,
      hub: { fetch: hf.fetch },
      templates: {
        source: makeTemplateIndexSource({
          fetch: (input) => {
            indexAsked = true;
            return pypi.fetch(input);
          },
          dir: join(dataDir, 'wheels'),
        }),
        lookup: hub.lookup,
        search: hub.search,
        store: makeEntryStore({ dir: join(dataDir, 'catalog') }),
        thumb: () => Promise.resolve(undefined),
        fixture: (home) => {
          asked.push(home);
          return Promise.resolve({ id: home, info: TEMPLATE_OBJECT_INFO });
        },
        seed: [],
      },
    });
    apps.push(app);
    const client: Client = clientFor((await app.start()).url);

    await client.settings.set({ paths: { engine: newHome() } });
    asked.length = 0;
    await client.models.catalog({});

    await waitFor(() => asked.includes(newHome()), 'the catalog to read the new home’s list');
    // the refresh finds no release and says so: let it end before the studio stops with its log
    await waitFor(() => indexAsked, 'the refresh to ask the index');
    await new Promise((resolve) => setImmediate(resolve));
    expect(asked).not.toContain(oldHome());
  });

  it('reads the new home as not installed, leaves the old one untouched and installs into the new one', async () => {
    writeConfig({ paths: { engine: oldHome() } });
    const first = await startStudio(oldBox);
    await installAndWait(first.client);
    const oldFiles = snapshot(oldHome());
    expect(Object.keys(oldFiles)).toContain('install.json');

    // the move is live: the running studio reads the new folder at once (nothing is installed there) and never touches the old one
    const moved = await first.client.settings.set({ paths: { engine: newHome() } });
    expect(moved.paths.engine).toBe(newHome());
    expect(await first.client.environment.status()).toEqual({
      state: 'not-installed',
      home: newHome(),
      llama: { state: 'not-supplied' },
    });
    expect(existsSync(newHome())).toBe(false);
    expect(snapshot(oldHome())).toEqual(oldFiles);
    await first.app.stop();

    // the next start: not installed in the new home, nothing created there, nothing read from the old one
    const second = await startStudio(newBox);
    expect(await second.client.environment.status()).toEqual({
      state: 'not-installed',
      home: newHome(),
      llama: { state: 'not-supplied' },
    });
    const status = await second.client.system.status();
    expect(status.engine.message).toContain('not installed');
    expect(status.engine.state).toBe('stopped');
    expect(existsSync(newHome())).toBe(false);
    expect(second.machine.calls).toEqual([]);
    expect(snapshot(oldHome())).toEqual(oldFiles);

    // the install goes to the new home only
    await installAndWait(second.client);
    expect(second.machine.calls.length).toBeGreaterThan(0);
    const record = readFileSync(join(newHome(), 'install.json'), 'utf8');
    const modelPaths = readFileSync(join(newHome(), 'extra_model_paths.yaml'), 'utf8');
    expect(JSON.parse(record)).toMatchObject({ paths: { home: newHome() } });
    // nothing the installer ran, wrote or recorded names the old home
    const oldSpelling = asJson(oldHome());
    expect(record).not.toContain(oldSpelling);
    expect(modelPaths).not.toContain(oldHome());
    expect(JSON.stringify(second.machine.calls.map((call) => call.spec))).not.toContain(
      oldSpelling,
    );
    expect(JSON.stringify(second.machine.calls.map((call) => call.spec))).not.toContain(
      asJson(oldBox.root),
    );
    // the launcher's record is the data dir's, not a home's: the install never wrote it
    expect(existsSync(join(dataDir, 'run', 'engine.json'))).toBe(false);
    // the engine slot swapped to the new install without a restart
    expect((await second.client.system.status()).engine.message ?? '').not.toContain(
      'not installed',
    );
    // the slot holds the new home's install: its version and lock are the new record's
    const written = JSON.parse(record) as { comfyui: { tag: string }; lock: { sha256: string } };
    expect(await second.client.environment.status()).toEqual({
      state: 'installed',
      build: 'cu130',
      home: newHome(),
      llama: { state: 'not-supplied' },
      version: written.comfyui.tag,
      lock: written.lock.sha256,
    });
    expect(snapshot(oldHome())).toEqual(oldFiles);
    await second.app.stop();

    // pointing back at the old home finds its install intact: a valid install.json there is "installed"
    writeConfig({ paths: { engine: oldHome() } });
    const third = await startStudio(oldBox);
    expect((await third.client.environment.status()).state).toBe('installed');
    expect(third.machine.calls).toEqual([]);
    expect(snapshot(oldHome())).toEqual(oldFiles);
  });

  it('judges every folder and reads the hardware against the new home at once after the move, with no restart', async () => {
    writeConfig({ paths: { engine: oldHome() } });
    const probe = fakeHardwareProbe(HARDWARE_CLASSES.nvidia12);
    const readAt: string[] = [];
    let homeNow = (): string => '';
    const hardware: HardwareDoor = {
      probe: (engineHome) => {
        homeNow = engineHome;
        return {
          read: () => {
            readAt.push(engineHome());
            return probe.read();
          },
        };
      },
      refreshWindowMs: 0,
    };
    const { client } = await startStudio(oldBox, undefined, undefined, {
      hardware,
      enginesDir: join(dataDir, 'engines'),
    });
    const insideOld = join(oldHome(), 'models');
    const insideNew = join(newHome(), 'models');
    expect(await refusalOf(client.settings.set({ paths: { models: insideOld } }))).toMatchObject({
      data: { key: 'paths.models' },
    });

    await client.settings.set({ paths: { engine: newHome() } });

    // the old home is a folder like any other now; the new one is the engine's
    expect(await refusalOf(client.settings.set({ paths: { models: insideNew } }))).toMatchObject({
      data: { key: 'paths.models' },
    });
    expect((await client.settings.set({ paths: { models: insideOld } })).paths.models).toBe(
      insideOld,
    );
    await client.system.hardware({ refresh: true });
    expect(homeNow()).toBe(newHome());
    expect(readAt.at(-1)).toBe(newHome());
  });

  it('refuses a move while the installer works, and takes it once the install is cancelled', async () => {
    writeConfig({ paths: { engine: oldHome() } });
    const { client, machine } = await startStudio(oldBox, { hangOn: 'uv pip sync' });
    await client.environment.install();
    await machine.hanging; // the install holds the engine slot and has captured the old folder

    const refused = await refusalOf(client.settings.set({ paths: { engine: newHome() } }));
    expect(refused).toMatchObject({
      code: 'CONFLICT',
      data: { key: 'paths.engine', reason: 'busy' },
    });
    expect((await client.settings.get()).paths.engine).toBe(oldHome());

    await client.environment.cancel();
    const moved = await client.settings.set({ paths: { engine: newHome() } });
    expect(moved.paths.engine).toBe(newHome());
  });

  it('does not take an install record copied from the old home for an install of the new one', async () => {
    writeConfig({ paths: { engine: oldHome() } });
    const first = await startStudio(oldBox);
    await installAndWait(first.client);
    await first.app.stop();

    // a hand copy of the record alone: it still names the old home
    mkdirSync(newHome(), { recursive: true });
    writeFileSync(join(newHome(), 'install.json'), readFileSync(join(oldHome(), 'install.json')));
    writeConfig({ paths: { engine: newHome() } });

    const second = await startStudio(newBox);
    expect(await second.client.environment.status()).toEqual({
      state: 'not-installed',
      home: newHome(),
      llama: { state: 'not-supplied' },
    });
    expect((await second.client.system.status()).engine.message).toContain('not installed');

    await installAndWait(second.client);
    const record = JSON.parse(readFileSync(join(newHome(), 'install.json'), 'utf8')) as {
      paths: { home: string };
    };
    expect(record.paths.home).toBe(newHome());
  });
});

describe('folders.move of the engine: nothing to carry, and a stop', () => {
  it('refuses a move of a home that holds no engine and rebuilds nothing', async () => {
    writeConfig({ paths: { engine: oldHome() } });
    const { client, machine } = await startStudio(oldBox, undefined, true);

    expect(await refusalOf(client.folders.move({ kind: 'engine', to: newHome() }))).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'nothing-to-move' },
    });
    expect(machine.calls).toEqual([]);
    expect(await client.folders.status()).toEqual({ state: 'idle' });
    expect((await client.settings.get()).paths.engine).toBe(oldHome());
  });

  it('keeps the old home in use and its files in place when the move is stopped', async () => {
    writeConfig({ paths: { engine: oldHome() } });
    let armed = false;
    let hit!: () => void;
    const reached = new Promise<void>((resolve) => {
      hit = resolve;
    });
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const { client } = await startStudio(
      oldBox,
      {
        before: {
          'uv venv': async () => {
            if (!armed) return;
            hit();
            await gate;
          },
        },
      },
      true,
    );
    await installAndWait(client);
    const before = snapshot(oldHome());

    armed = true;
    await client.folders.move({ kind: 'engine', to: newHome() });
    await reached;
    await client.folders.cancel();
    open();
    await waitFor(async () => (await client.folders.status()).state === 'failed', 'the stop');

    expect(await client.folders.status()).toMatchObject({ state: 'failed', cause: 'cancelled' });
    expect((await client.settings.get()).paths.engine).toBe(oldHome());
    expect(snapshot(oldHome())).toEqual(before);
  });
});

describe('folders.move of the engine', () => {
  it('carries llama.cpp to the new engines root with the engine and clears the old llama folder by its files', async () => {
    writeConfig({ paths: { engine: oldHome() } });
    const { client } = await startStudio(oldBox, undefined, true);
    await installAndWait(client);
    const oldLlama = join(oldBox.root, 'llama');
    const newLlama = join(newBox.root, 'llama');
    mkdirSync(join(oldLlama, 'bin'), { recursive: true });
    writeFileSync(join(oldLlama, 'llama-server.exe'), 'server');
    writeFileSync(join(oldLlama, 'bin', 'ggml.dll'), 'ggml');

    await client.folders.move({ kind: 'engine', to: newHome() });
    await waitFor(async () => (await client.folders.status()).state === 'done', 'the engine move');

    expect(await client.folders.status()).toMatchObject({ state: 'done', kind: 'engine' });
    expect((await client.settings.get()).paths.engine).toBe(newHome());
    expect(readFileSync(join(newLlama, 'llama-server.exe'), 'utf8')).toBe('server');
    expect(readFileSync(join(newLlama, 'bin', 'ggml.dll'), 'utf8')).toBe('ggml');
    expect(existsSync(join(oldLlama, 'llama-server.exe'))).toBe(false);
    expect(existsSync(join(oldLlama, 'bin', 'ggml.dll'))).toBe(false);
  });
});
