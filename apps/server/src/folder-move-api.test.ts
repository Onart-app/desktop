/**
 * `folders.move` through the real API on a studio started on port 0 with its own data dir: the models folder's files are copied
 * and checked, the folder in force switches live, the old copies go, and the journal of the move is ended.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import {
  listSharingConfigs,
  makeGalleryFiles,
  MODELS_ROOT_RECORD_FILE,
  registerSharingConfig,
} from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { clearedAgainst } from './folder-move.ts';
import { detectRuntimeLayout } from './runtime-layout.ts';
import { noGpu } from './testing/no-gpu.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';

let base: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  base = mkdtempSync(join(tmpdir(), 'server-folder-move-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

/**
 * Waits until the models folder `folder` lists the studio. A studio lists itself in the folder it uses in the background; a move that
 * starts before that ends can see the record written after the studio left, which keeps the old folder.
 */
const listsTheStudio = (folder: string): Promise<void> =>
  waitFor(
    async () => (await listSharingConfigs(folder, MODELS_ROOT_RECORD_FILE)).length === 1,
    'the folder to list the studio',
  );

describe('folders.move', () => {
  it('moves the models folder: copied, checked, switched live, the old copies deleted', async () => {
    const from = join(base, 'models-old');
    const to = join(base, 'models-new');
    mkdirSync(join(from, 'checkpoints'), { recursive: true });
    writeFileSync(join(from, 'checkpoints', 'a.bin'), 'weights');
    const app = createApp(await loadConfig({ dataDir: join(base, 'data'), port: 0 }), {
      gpu: noGpu,
    });
    apps.push(app);
    const lead = clientFor((await app.start()).url);
    await lead.settings.set({ paths: { models: from } });
    await listsTheStudio(from);

    const first = await lead.folders.move({ kind: 'models', to });
    expect(first).toMatchObject({ state: 'moving', kind: 'models' });
    await waitFor(async () => (await lead.folders.status()).state === 'done', 'the move');

    expect((await lead.settings.get()).pathsInForce.models).toBe(to);
    expect(readFileSync(join(to, 'checkpoints', 'a.bin'), 'utf8')).toBe('weights');
    expect(existsSync(from)).toBe(false);
    expect(await lead.folders.status()).toMatchObject({ state: 'done', stayed: 0 });
  });

  it('lists the studio in the record of the new models folder as the move ends, not at the next start', async () => {
    const from = join(base, 'models-old');
    const to = join(base, 'models-new');
    mkdirSync(join(from, 'checkpoints'), { recursive: true });
    writeFileSync(join(from, 'checkpoints', 'a.bin'), 'weights');
    const data = join(base, 'data');
    const app = createApp(await loadConfig({ dataDir: data, port: 0 }), { gpu: noGpu });
    apps.push(app);
    const lead = clientFor((await app.start()).url);
    await lead.settings.set({ paths: { models: from } });
    await listsTheStudio(from);

    await lead.folders.move({ kind: 'models', to });
    await waitFor(
      async () =>
        (await listSharingConfigs(to, MODELS_ROOT_RECORD_FILE)).length === 1 &&
        (await lead.folders.status()).state === 'done',
      'the new folder to list the studio',
    );
    expect(await listSharingConfigs(to, MODELS_ROOT_RECORD_FILE)).toEqual([
      join(data, 'config.json'),
    ]);
    // the record was never carried: the studio left the old one, which then listed nobody and went with its folder
    expect(existsSync(from)).toBe(false);
  });

  it('refuses a move of a models folder another copy of Onart lists itself in, before anything is copied', async () => {
    const from = join(base, 'models-shared');
    const to = join(base, 'models-new');
    mkdirSync(join(from, 'checkpoints'), { recursive: true });
    writeFileSync(join(from, 'checkpoints', 'a.bin'), 'weights');
    const other = join(base, 'Onart-dev', 'data', 'config.json');
    mkdirSync(join(base, 'Onart-dev', 'data'), { recursive: true });
    writeFileSync(other, '{}');
    await registerSharingConfig(from, other, MODELS_ROOT_RECORD_FILE);
    const app = createApp(await loadConfig({ dataDir: join(base, 'data'), port: 0 }), {
      gpu: noGpu,
    });
    apps.push(app);
    const lead = clientFor((await app.start()).url);
    await lead.settings.set({ paths: { models: from } });

    expect(await refusalOf(lead.folders.move({ kind: 'models', to }))).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'shared', by: join(base, 'Onart-dev') },
    });
    expect(existsSync(to)).toBe(false);
    expect(readFileSync(join(from, 'checkpoints', 'a.bin'), 'utf8')).toBe('weights');
    expect((await lead.settings.get()).pathsInForce.models).toBe(from);
  });

  it('refuses a move of a models folder that holds nothing but its record, and leaves no journal or status', async () => {
    const from = join(base, 'models-empty');
    const to = join(base, 'models-new');
    mkdirSync(from, { recursive: true });
    const app = createApp(await loadConfig({ dataDir: join(base, 'data'), port: 0 }), {
      gpu: noGpu,
    });
    apps.push(app);
    const lead = clientFor((await app.start()).url);
    await lead.settings.set({ paths: { models: from } });
    // the studio lists itself in the folder it uses: its record is no model of the folder's
    await listsTheStudio(from);

    expect(await refusalOf(lead.folders.move({ kind: 'models', to }))).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'nothing-to-move' },
    });
    expect(existsSync(to)).toBe(false);
    expect(existsSync(join(base, 'data', 'run', 'folder-move.json'))).toBe(false);
    expect(await lead.folders.status()).toEqual({ state: 'idle' });
    expect((await lead.settings.get()).pathsInForce.models).toBe(from);
  });

  it('refuses every download into the models folder while it moves, and takes them again after', async () => {
    const from = join(base, 'models-old');
    const to = join(base, 'models-new');
    mkdirSync(from, { recursive: true });
    writeFileSync(join(from, 'a.bin'), 'weights');
    const real = makeGalleryFiles();
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const app = createApp(await loadConfig({ dataDir: join(base, 'data'), port: 0 }), {
      gpu: noGpu,
      moveFiles: { ...real, copy: async (...args) => (await gate, real.copy(...args)) },
    });
    apps.push(app);
    const lead = clientFor((await app.start()).url);
    await lead.settings.set({ paths: { models: from } });
    await listsTheStudio(from);

    await lead.folders.move({ kind: 'models', to });
    const downloads = [
      lead.models.download({ targets: ['any'] }),
      lead.loras.download({ model: 'any', repo: 'owner/repo', path: 'a.safetensors' }),
      lead.llm.download({ repo: 'owner/repo', path: 'a.gguf' }),
      lead.helpers.download({ id: 'upscaler:a.pth' }),
    ];
    for (const refused of await Promise.all(downloads.map((call) => refusalOf(call)))) {
      expect(refused).toMatchObject({ code: 'CONFLICT', data: { reason: 'moving' } });
    }

    open();
    await waitFor(async () => (await lead.folders.status()).state === 'done', 'the move');
    expect(await refusalOf(lead.models.download({ targets: ['any'] }))).not.toMatchObject({
      data: { reason: 'moving' },
    });
  });

  it('refuses an engine move in a studio that does not own the engine home: nothing is copied or cleared', async () => {
    const layout = { ...detectRuntimeLayout(), ownsEngineHome: false };
    const to = join(base, 'engines', 'comfy');
    const app = createApp(await loadConfig({ dataDir: join(base, 'data'), port: 0 }, layout), {
      gpu: noGpu,
      layout,
    });
    apps.push(app);
    const lead = clientFor((await app.start()).url);

    expect(await refusalOf(lead.folders.move({ kind: 'engine', to }))).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'not-owned' },
    });
    expect(existsSync(to)).toBe(false);
    expect(existsSync(join(base, 'data', 'run', 'folder-move.json'))).toBe(false);
    expect(await lead.folders.status()).toEqual({ state: 'idle' });
  });

  describe('the Onart folder, which holds the models and the engines', () => {
    /** A studio whose models folder and engines' root stand in `old`, with a model file in it; the engine home is its own. */
    const studioIn = async (old: string, moveFiles?: ReturnType<typeof makeGalleryFiles>) => {
      mkdirSync(join(old, 'models', 'checkpoints'), { recursive: true });
      writeFileSync(join(old, 'models', 'checkpoints', 'a.bin'), 'weights');
      const layout = { ...detectRuntimeLayout(), ownsEngineHome: true };
      const app = createApp(await loadConfig({ dataDir: join(base, 'data'), port: 0 }, layout), {
        gpu: noGpu,
        layout,
        ...(moveFiles === undefined ? {} : { moveFiles }),
      });
      apps.push(app);
      const lead = clientFor((await app.start()).url);
      await lead.settings.set({
        paths: { models: join(old, 'models'), engine: join(old, 'engines', 'comfy') },
      });
      await listsTheStudio(join(old, 'models'));
      return lead;
    };

    it('moves both below the new folder as one status, and switches them together', async () => {
      const old = join(base, 'onart');
      const to = join(base, 'moved');
      const lead = await studioIn(old);

      const first = await lead.folders.move({ kind: 'root', to });
      expect(first).toMatchObject({ state: 'moving', kind: 'root', from: old, to });
      await waitFor(async () => (await lead.folders.status()).state === 'done', 'the move');

      const { pathsInForce } = await lead.settings.get();
      expect(pathsInForce.models).toBe(join(to, 'models'));
      expect(pathsInForce.engine).toBe(join(to, 'engines'));
      expect(readFileSync(join(to, 'models', 'checkpoints', 'a.bin'), 'utf8')).toBe('weights');
      expect(existsSync(join(old, 'models'))).toBe(false);
      expect(await lead.folders.status()).toMatchObject({ state: 'done', kind: 'root' });
    });

    it('a stop leaves both in the old folder in use, with every old file', async () => {
      const old = join(base, 'onart');
      const real = makeGalleryFiles();
      let open!: () => void;
      const gate = new Promise<void>((resolve) => {
        open = resolve;
      });
      const lead = await studioIn(old, {
        ...real,
        copy: async (...args) => (await gate, real.copy(...args)),
      });

      await lead.folders.move({ kind: 'root', to: join(base, 'moved') });
      await lead.folders.cancel();
      open();
      await waitFor(async () => (await lead.folders.status()).state === 'failed', 'the stop');

      const { pathsInForce } = await lead.settings.get();
      expect(pathsInForce.models).toBe(join(old, 'models'));
      expect(pathsInForce.engine).toBe(join(old, 'engines'));
      expect(readFileSync(join(old, 'models', 'checkpoints', 'a.bin'), 'utf8')).toBe('weights');
    });
  });

  it("clears the repo's default engine home as the checkout it is, from a worktree too, and any other home as a copy", () => {
    const layout = detectRuntimeLayout();
    const dataDir = join(base, 'data');
    const repoHome = layout.engineHome(dataDir);
    expect(clearedAgainst(layout, dataDir, repoHome)).toBe(resolve(repoHome));
    expect(clearedAgainst(layout, dataDir, join(base, 'comfy'))).toBe(
      resolve(layout.engineResources),
    );
  });
});
