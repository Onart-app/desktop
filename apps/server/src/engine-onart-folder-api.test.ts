/**
 * The engine in an Onart folder that holds the models: builds go to `<Onart folder>\engines`, a finished build of the same identity
 * is taken instead of building again, and a build an attempt made that fails goes to the trash (the studio of
 * `testing/environment-studio.ts`: the fake machine, a fake trash, no network).
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { makeSandbox, writeFakeEngineHome } from '@onart/infra/testing';
import { lockSha256, registerSharingConfig } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { startEnvironmentStudio, stateOf } from './testing/environment-studio.ts';

import type { StudioApp } from './create-app.ts';
import type { EnvironmentStudioOptions } from './testing/environment-studio.ts';
import type { Sandbox } from '@onart/infra/testing';

let dataDir: string;
let box: Sandbox;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-engine-onart-folder-'));
  box = makeSandbox();
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  await box.cleanup();
});

/** His layout: the Onart folder with an empty `engines` named as the engine folder and a `models` folder that holds models. */
const onartFolder = (): { root: string; engines: string; models: string } => {
  const root = join(box.root, 'onart');
  const [engines, models] = [join(root, 'engines'), join(root, 'models')];
  mkdirSync(engines, { recursive: true });
  mkdirSync(join(models, 'diffusion_models'), { recursive: true });
  writeFileSync(join(models, 'diffusion_models', 'model.safetensors'), 'weights');
  writeFileSync(
    join(dataDir, 'config.json'),
    JSON.stringify({ paths: { engine: engines, models } }),
  );
  return { root, engines, models };
};

/** The name every build of the pinned engine takes: the tag and the first eight characters of the lock. */
const buildName = async (): Promise<string> =>
  `comfy-v0.44.2-${(await lockSha256(join(box.resources, 'requirements.lock'))).slice(0, 8)}`;

/** A studio on his layout whose trash records the folders sent to it. */
const startOn = async (engines: string, options: EnvironmentStudioOptions = {}) => {
  const trashed: string[] = [];
  const studio = await startEnvironmentStudio(
    { dataDir, box, apps },
    {
      home: engines,
      mode: 'packaged',
      // an installed app's engines' root: the folder the home it names stands in, else its own engine folder
      enginesDir: (_dataDir, engine) =>
        engine === undefined ? join(box.root, 'app-engine') : dirname(resolve(engine)),
      trash: (folder) => {
        trashed.push(folder);
        return Promise.resolve('recycled');
      },
      ...options,
    },
  );
  return { ...studio, trashed };
};

describe('the engine in an Onart folder that holds the models', () => {
  it('builds in the engines folder beside the models and runs from there', async () => {
    const { engines } = onartFolder();
    const { client, trashed } = await startOn(engines);

    await client.environment.install();
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the engine to be installed',
    );

    const home = join(engines, await buildName());
    expect((await client.settings.get()).paths.engine).toBe(home);
    expect(await client.environment.status()).toMatchObject({
      state: 'installed',
      home: resolve(home),
    });
    expect(trashed).toEqual([]);
  });

  it('takes the newest of his three finished builds into the engines folder and sends the other two to the trash, with no download', async () => {
    const { root, engines } = onartFolder();
    const name = await buildName();
    const lock = await lockSha256(join(box.resources, 'requirements.lock'));
    const builds = [name, `${name}-2`, `${name}-3`].map((one) => join(root, one));
    for (const [at, build] of builds.entries()) {
      await writeFakeEngineHome(build, lock);
      const time = new Date(Date.UTC(2026, 11, 7, 9, 45 + at));
      utimesSync(join(build, 'install.json'), time, time);
    }
    const { client, machine, trashed } = await startOn(engines);

    await client.environment.install();
    await waitFor(async () => (await stateOf(client)) === 'installed', 'the build to be taken');

    const home = join(engines, name);
    expect((await client.settings.get()).paths.engine).toBe(home);
    expect(await client.environment.status()).toMatchObject({
      state: 'installed',
      home: resolve(home),
    });
    expect(trashed.map((one) => resolve(one)).sort()).toEqual(builds.slice(0, 2).sort());
    expect(readdirSync(engines).filter((one) => !one.startsWith('.'))).toEqual([name]);
    expect(machine.calls).toEqual([]);
  });

  it('never sends away a build another copy of Onart runs from the engines folder, listed in that folder’s record', async () => {
    const { engines } = onartFolder();
    const name = await buildName();
    const lock = await lockSha256(join(box.resources, 'requirements.lock'));
    const [newest, theirs] = [join(engines, name), join(engines, `${name}-2`)];
    for (const [at, build] of [theirs, newest].entries()) {
      await writeFakeEngineHome(build, lock);
      const time = new Date(Date.UTC(2026, 11, 7, 9, 45 + at));
      utimesSync(join(build, 'install.json'), time, time);
    }
    // the other copy is on the new layout: its home lies in `engines`, so it is listed in the record of `engines`, not of the Onart folder
    const other = join(box.root, 'other', 'data');
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, 'config.json'), JSON.stringify({ paths: { engine: theirs } }));
    await registerSharingConfig(engines, join(other, 'config.json'));
    const { client, trashed } = await startOn(engines);

    await client.environment.install();
    await waitFor(async () => (await stateOf(client)) === 'installed', 'the build to be taken');

    expect((await client.settings.get()).paths.engine).toBe(newest);
    expect(trashed).toEqual([]);
    expect(
      readdirSync(engines)
        .filter((one) => one.startsWith('comfy'))
        .sort(),
    ).toEqual([name, `${name}-2`]);
  });

  it('updates a home of the older layout into the engines folder, carries llama.cpp along and removes the home it left once ready', async () => {
    const { root, models } = onartFolder();
    const old = join(root, 'comfy');
    await writeFakeEngineHome(old, await lockSha256(join(box.resources, 'requirements.lock')));
    const record = join(old, 'install.json');
    const written = JSON.parse(readFileSync(record, 'utf8')) as Record<string, unknown>;
    writeFileSync(
      record,
      JSON.stringify({ ...written, comfyui: { tag: 'v0.40.0', commit: 'a'.repeat(40) } }),
    );
    mkdirSync(join(root, 'llama'));
    writeFileSync(join(root, 'llama', 'llama-server.exe'), 'server');
    writeFileSync(join(root, 'llama', '.onart-llama.json'), JSON.stringify({ build: 1 }));
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify({ paths: { engine: old, models } }));
    const { client, studio } = await startOn(old);

    await client.environment.sync();
    await waitFor(async () => (await stateOf(client)) === 'installed', 'the update to be built');

    const home = join(root, 'engines', await buildName());
    expect((await client.settings.get()).paths.engine).toBe(home);
    expect(readFileSync(join(root, 'engines', 'llama', 'llama-server.exe'), 'utf8')).toBe('server');
    expect(existsSync(join(root, 'llama'))).toBe(false);
    studio.events.publish({
      type: 'engine.status',
      data: { kind: 'comfy', state: 'ready', model: null },
    });
    await waitFor(() => !existsSync(record), 'the home it left to go');
    expect(readdirSync(join(models, 'diffusion_models'))).toEqual(['model.safetensors']);
  });

  it('sends the build of a failed attempt to the trash and keeps the folders that were there', async () => {
    const { engines } = onartFolder();
    const { client, trashed } = await startOn(engines, {
      machine: { failing: { 'uv pip sync': 1 } },
    });

    await client.environment.install();
    await waitFor(async () => (await stateOf(client)) === 'failed', 'the install to fail');

    expect(trashed).toEqual([join(engines, await buildName())]);
    expect((await client.settings.get()).paths.engine).toBe(engines);
  });

  it('refuses before building when the folder rules refuse the place, with the typed reason and the folders', async () => {
    const { engines } = onartFolder();
    // the models folder lies in the engines folder: no build may go there
    const inside = join(engines, 'models');
    mkdirSync(inside);
    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({ paths: { engine: engines, models: inside } }),
    );
    const { client, trashed } = await startOn(engines);

    const refusal = await client.environment.install().catch((error: unknown) => error);

    expect(refusal).toMatchObject({
      code: 'INVALID_INPUT',
      data: {
        problems: [
          {
            kind: 'folder',
            path: join(engines, await buildName()),
            reason: 'holds',
            what: 'models',
            at: inside,
          },
        ],
      },
    });
    expect(readdirSync(engines)).toEqual(['models']);
    expect(trashed).toEqual([]);
  });
});
