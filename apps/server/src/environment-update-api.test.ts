/**
 * `environment.sync` of an engine whose pinned ComfyUI or pack moved: the pinned engine is built in a folder beside the one in
 * use and `paths.engine` points at it only after the build passed (the studio of `testing/environment-studio.ts`).
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, parse, resolve } from 'node:path';

import { makeSandbox } from '@onart/infra/testing';
import { waitFor } from '@onart/contracts/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { startEnvironmentStudio, stateOf } from './testing/environment-studio.ts';

import type { EnvironmentClient as Client } from './testing/environment-studio.ts';
import type { StudioApp } from './create-app.ts';
import type { EnvironmentStudioOptions } from './testing/environment-studio.ts';
import type { Sandbox } from '@onart/infra/testing';

let dataDir: string;
let box: Sandbox;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-environment-update-'));
  box = makeSandbox();
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  await box.cleanup();
});

const startStudio = (options: EnvironmentStudioOptions = {}) =>
  startEnvironmentStudio({ dataDir, box, apps }, options);

describe('environment: an update builds the pinned engine beside the one in use', () => {
  /** Installs, then makes the record read as an engine whose ComfyUI is an older commit and whose lock is the shipped one (the state met on a real engine). */
  const installedBehind = async (client: Client, home = box.home): Promise<string> => {
    await client.environment.install();
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the environment to be installed',
    );
    const file = join(home, 'install.json');
    const record = JSON.parse(readFileSync(file, 'utf8')) as {
      comfyui: { tag: string; commit: string };
    };
    writeFileSync(
      file,
      JSON.stringify({ ...record, comfyui: { tag: 'v0.40.0', commit: 'a'.repeat(40) } }),
    );
    return file;
  };

  const engineFolder = async (client: Client): Promise<string | undefined> =>
    (await client.settings.get()).paths.engine;

  it('reads the update on a home behind on ComfyUI with the same lock, builds aside, then points paths.engine at it', async () => {
    const { client, published } = await startStudio();
    await installedBehind(client);
    const behind = await client.environment.status();
    expect(behind).toMatchObject({ state: 'needs-sync', version: 'v0.40.0', which: ['comfyui'] });

    expect((await client.environment.sync()).state).toBe('installing');
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the environment to be updated',
    );

    const aside = await engineFolder(client);
    expect(aside).toBeDefined();
    expect(resolve(aside ?? '')).not.toBe(resolve(box.home));
    expect(parse(resolve(aside ?? '')).dir).toBe(parse(resolve(box.home)).dir);
    expect(await client.environment.status()).toMatchObject({
      state: 'installed',
      version: 'v0.44.2',
      home: resolve(aside ?? ''),
    });
    // the engine he had stays whole, still at the commit it had
    expect(readFileSync(join(box.home, 'install.json'), 'utf8')).toContain('v0.40.0');
    expect(existsSync(join(box.home, 'ComfyUI', 'main.py'))).toBe(true);
    // the event that ends the run says what moved
    expect(published().at(-1)).toMatchObject({
      state: 'installed',
      updated: { which: ['comfyui'], from: 'v0.40.0', to: 'v0.44.2' },
    });
  });

  it('follows the pin with no press: a studio started with an engine behind builds the new one and switches to it', async () => {
    const first = await startStudio();
    await installedBehind(first.client);
    await first.app.stop();
    const { client, published } = await startStudio({ followEnginePin: true });

    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the engine to follow its pin',
    );

    const aside = await engineFolder(client);
    expect(resolve(aside ?? '')).not.toBe(resolve(box.home));
    expect(await client.environment.status()).toMatchObject({
      state: 'installed',
      version: 'v0.44.2',
      home: resolve(aside ?? ''),
    });
    expect(readFileSync(join(box.home, 'install.json'), 'utf8')).toContain('v0.40.0');
    expect(published().at(-1)).toMatchObject({
      state: 'installed',
      updated: { which: ['comfyui'], from: 'v0.40.0', to: 'v0.44.2' },
    });
  });

  it('starts no install by itself in a studio that does not follow the pin: the engine behind stays needs-sync', async () => {
    const first = await startStudio();
    await installedBehind(first.client);
    await first.app.stop();
    const { client } = await startStudio();

    expect(await client.environment.status()).toMatchObject({
      state: 'needs-sync',
      version: 'v0.40.0',
    });
    expect(await engineFolder(client)).toBeUndefined();
  });

  it('adds a pinned pack the home lacks in place: no build beside, only the pack fetched, paths.engine untouched', async () => {
    const { client, machine } = await startStudio();
    await client.environment.install();
    await waitFor(
      async () => (await stateOf(client)) === 'installed',
      'the environment to be installed',
    );
    // the engine runs the pinned ComfyUI and lock, and has never had the pack
    const file = join(box.home, 'install.json');
    const record = JSON.parse(readFileSync(file, 'utf8')) as { packs: { name: string }[] };
    const [pack] = record.packs;
    const original = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    writeFileSync(file, JSON.stringify({ ...original, packs: [] }));
    rmSync(join(box.home, 'custom_nodes', pack?.name ?? ''), { recursive: true });
    const before = readdirSync(box.root);
    expect(await client.environment.status()).toMatchObject({
      state: 'needs-sync',
      which: ['pack'],
    });
    const installs = machine.calls.length;

    await client.environment.sync();
    await waitFor(async () => (await stateOf(client)) === 'installed', 'the pack to be added');

    expect(readdirSync(box.root)).toEqual(before);
    expect(await engineFolder(client)).toBeUndefined();
    expect(existsSync(join(box.home, 'custom_nodes', pack?.name ?? '', 'LICENSE'))).toBe(true);
    // only the pack was fetched and unpacked: ComfyUI and the venv stand as they were
    expect(machine.calls.slice(installs).filter((call) => call.key === 'tar -x')).toHaveLength(1);
    expect(await client.environment.status()).toMatchObject({
      state: 'installed',
      home: resolve(box.home),
    });
  });

  it('removes the engine he had once the new one is ready, his own file in it kept with its folder', async () => {
    const home = join(box.root, 'comfy');
    const { client, studio } = await startStudio({ home, mode: 'packaged' });
    await installedBehind(client, home);
    writeFileSync(join(home, 'my-notes.txt'), 'mine');
    await client.environment.sync();
    await waitFor(async () => (await stateOf(client)) === 'installed', 'the update to be built');

    // nothing starts by itself: the build he had stays until the new one has run
    expect(existsSync(join(home, 'install.json'))).toBe(true);
    studio.events.publish({
      type: 'engine.status',
      data: { kind: 'comfy', state: 'ready', model: null },
    });

    await waitFor(() => !existsSync(join(home, 'install.json')), 'the old build to go');
    // what the install copied is gone, his file stays (the checkout this test faked a commit for is not ours to judge)
    expect(readdirSync(home)).toContain('my-notes.txt');
    expect(readdirSync(home)).not.toContain('launch.py');
    expect(existsSync(join(resolve((await engineFolder(client)) ?? ''), 'install.json'))).toBe(
      true,
    );
  });

  it('leaves paths.engine and the engine in use alone when the build fails', async () => {
    let failing = false;
    const { client } = await startStudio({
      machine: {
        failing: {
          get 'uv pip sync'() {
            return failing ? 1 : undefined;
          },
        },
      },
    });
    await installedBehind(client);
    failing = true;

    await client.environment.sync();
    await waitFor(async () => (await stateOf(client)) === 'failed', 'the update to fail');

    expect(await engineFolder(client)).toBeUndefined();
    expect(await client.environment.status()).toMatchObject({
      state: 'failed',
      version: 'v0.40.0',
      retry: 'sync',
    });
    expect(readFileSync(join(box.home, 'install.json'), 'utf8')).toContain('v0.40.0');
  });
});
