/**
 * `environment.install | sync | cancel` with `engine: 'llama'`: llama.cpp's download and update on a studio started on
 * port 0 with its own data dir, an engines folder in a sandbox under the temp dir, a fake release behind the download and the build
 * read from a stand-in `llama-server.exe`. The user's `engines` folder is never read.
 */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeFakeLlamaRelease, makeSandbox } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@onart/contracts/testing';

import { startEnvironmentStudio } from './testing/environment-studio.ts';
import { qwenProjectorBytes, qwenQ6Bytes } from './testing/fake-hf-gguf.ts';
import { QWEN_ID } from './testing/llm-world.ts';
import { refusalOf } from './testing/refusal.ts';

import type { StudioApp } from './create-app.ts';
import type { EnvironmentStudioOptions } from './testing/environment-studio.ts';
import type { FakeReleaseMode, Sandbox } from '@onart/infra/testing';

let dataDir: string;
let box: Sandbox;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-llama-engine-'));
  box = makeSandbox();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  await box.cleanup();
});

const startStudio = (options: EnvironmentStudioOptions = {}) =>
  startEnvironmentStudio({ dataDir, box, apps }, options);

/** The text of a stand-in `llama-server.exe`: its build, as the fake `--version` of these tests reads it. */
const buildIn = async (file: string): Promise<number | undefined> => {
  const build = Number.parseInt(await readFile(file, 'utf8').catch(() => ''), 10);
  return Number.isFinite(build) ? build : undefined;
};

/** A studio whose llama.cpp lives in the sandbox at build `build`, with a fake release of build 12327 behind the download. */
const startLlamaStudio = async (
  build: number | undefined,
  mode: FakeReleaseMode = 'ok',
  chosenModel = false,
) => {
  const exe = join(box.root, 'llama', 'llama-server.exe');
  const models = join(dataDir, 'models');
  if (chosenModel) {
    // the first run's state: the assistant's model is installed and chosen, llama.cpp is not there yet
    mkdirSync(join(models, 'llm'), { recursive: true });
    writeFileSync(join(models, 'llm', QWEN_ID), qwenQ6Bytes());
    writeFileSync(join(models, 'llm', 'mmproj-F16.gguf'), qwenProjectorBytes());
    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({ llm: { source: 'studio', local: { active: QWEN_ID } } }),
    );
  }
  if (build !== undefined) {
    mkdirSync(join(box.root, 'llama'), { recursive: true });
    writeFileSync(exe, String(build));
  }
  const release = makeFakeLlamaRelease(12327, () => mode);
  const studio = await startStudio({
    llm: {
      enginesDir: box.root,
      build: () => buildIn(exe),
      pin: () => Promise.resolve(release.pin),
      probeBuilt: async (file) => ({ build: await buildIn(file), options: true }),
      ...(chosenModel && { roots: [{ path: models, readOnly: false }] }),
    },
    fetch: release.fetch,
  });
  const llama = async () => (await studio.client.environment.status()).llama;
  const settled = () =>
    waitFor(
      async () => ['supplied', 'failed'].includes((await llama())?.state ?? ''),
      'the run to end',
    );
  return { ...studio, exe, llama, settled };
};

describe('environment: llama.cpp’s download and update', () => {
  it('brings an older build to the pinned one: the zips are fetched and checked, the folders switched, the old build kept once, the news on the events', async () => {
    const { client, exe, llama, settled, published } = await startLlamaStudio(11620);
    expect(await llama()).toEqual({ state: 'supplied', build: 11620, update: true, pinned: 12327 });

    const started = await client.environment.sync({ engine: 'llama' });
    expect(started.llama).toMatchObject({ state: 'updating', from: 11620, to: 12327 });
    await settled();

    expect(await llama()).toEqual({
      state: 'supplied',
      build: 12327,
      update: false,
      pinned: 12327,
    });
    expect(await buildIn(exe)).toBe(12327);
    expect(await buildIn(join(box.root, 'llama-b11620', 'llama-server.exe'))).toBe(11620);
    const states = published().flatMap((one) => (one.llama === undefined ? [] : [one.llama.state]));
    expect(states).toContain('updating');
    expect(states.at(-1)).toBe('supplied');
  });

  it('downloads the pinned build when none is there', async () => {
    const { client, exe, llama, settled } = await startLlamaStudio(undefined);
    expect(await llama()).toEqual({ state: 'not-supplied', pinned: 12327 });

    await client.environment.install({ engine: 'llama' });
    await settled();

    expect(await buildIn(exe)).toBe(12327);
  });

  it('tells every window the assistant can start once llama.cpp lands under a chosen model, with no restart and nothing started', async () => {
    const { client, studio, llama, settled } = await startLlamaStudio(undefined, 'ok', true);
    expect(await client.llm.server()).toMatchObject({ state: 'no-engine' });
    const states = () =>
      studio.events
        .readAfter(0)
        .flatMap((event) => (event.type === 'llm.server' ? [event.data.state] : []));
    expect(states()).not.toContain('stopped');

    await client.environment.install({ engine: 'llama' });
    await settled();

    // read from the events before any call looks again: the studio itself says it
    expect(await llama()).toMatchObject({ state: 'supplied' });
    expect(states().at(-1)).toBe('stopped');
    expect(await client.llm.server()).toMatchObject({ state: 'stopped' });
  });

  it('shows its zip as a row of the download chain, and a stop of the install ends it, takes the rows away and keeps the old build', async () => {
    const { client, exe, llama } = await startLlamaStudio(11620, 'hold');

    await client.environment.sync({ engine: 'llama' });
    await waitFor(
      async () =>
        (await client.models.downloads()).downloads.some(
          (row) => row.catalog === 'llama' && row.state === 'downloading',
        ),
      'the zip row',
    );
    expect((await client.models.downloads()).downloads[0]).toMatchObject({
      catalog: 'llama',
      label: { what: 'llama' },
    });

    await client.environment.cancel({ engine: 'llama' });

    await waitFor(async () => (await llama())?.state === 'supplied', 'the stop');
    await waitFor(
      async () => (await client.models.downloads()).downloads.length === 0,
      'the rows are gone',
    );
    expect(await buildIn(exe)).toBe(11620);
    expect(readdirSync(box.root)).not.toContain('llama-b12327');
  });

  it('leaves the old build in use and says why when what arrives is not the pinned file', async () => {
    const { client, exe, llama, settled } = await startLlamaStudio(11620, 'supply');

    await client.environment.sync({ engine: 'llama' });
    await settled();

    expect(await llama()).toMatchObject({
      state: 'failed',
      build: 11620,
      retry: 'sync',
      failure: { kind: 'supply' },
    });
    expect(await buildIn(exe)).toBe(11620);
    expect(readdirSync(box.root)).not.toContain('llama-b12327');
  });

  it('leaves a server whose build it cannot read as it is: no update, and the folder is not touched', async () => {
    const own = await startLlamaStudio(Number.NaN); // the stand-in's text names no build
    expect(await own.llama()).toEqual({ state: 'supplied', update: false, pinned: 12327 });

    const refused = await refusalOf(own.client.environment.sync({ engine: 'llama' }));

    expect(refused.code).toBe('CONFLICT');
    expect(readdirSync(box.root)).toContain('llama');
    expect(readdirSync(box.root)).not.toContain('llama-b12327');
  });
});
