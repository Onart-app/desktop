/**
 * `settings.folders`: the gallery, models and engine folders at rest on a studio started on port 0 with its own data dir
 * and a probe that stands for the disk. A call answers at once with the room on the drive and no size; the folder is
 * weighed in the background and the settings change announces it; an agent reads the same facts.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLIENT_HEADER, FoldersStatusSchema } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { makeFakeFolderMeter } from '@onart/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { noGpu } from './testing/no-gpu.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';

let base: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  base = mkdtempSync(join(tmpdir(), 'server-folders-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

describe('settings.folders', () => {
  it('answers at once with the free room and no size, weighs in the background, and has the sizes at the next call', async () => {
    const probe = makeFakeFolderMeter({}, 7_000);
    const app = createApp(await loadConfig({ dataDir: base, port: 0 }), {
      gpu: noGpu,
      folderMeter: probe,
    });
    apps.push(app);
    const studio = await app.start();
    const lead = clientFor(studio.url);
    const { pathsInForce } = await lead.settings.get();
    probe.setBytes(pathsInForce.gallery, 5_000);
    probe.setBytes(pathsInForce.engine, 9_000);

    const first = FoldersStatusSchema.parse(await lead.settings.folders());

    expect(first.gallery).toEqual({ path: pathsInForce.gallery, bytes: null, free: 7_000 });
    expect(first.engine.path).toBe(pathsInForce.engine);
    await waitFor(async () => (await lead.settings.folders()).gallery.bytes === 5_000, 'the sizes');
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    expect(await agent.settings.folders()).toMatchObject({
      gallery: { bytes: 5_000, free: 7_000 },
      engine: { bytes: 9_000, free: 7_000 },
    });
  });
});

describe('settings.openFolder', () => {
  it('opens a folder the studio names and refuses any other path, opening nothing', async () => {
    const opened: string[] = [];
    const app = createApp(await loadConfig({ dataDir: base, port: 0 }), {
      gpu: noGpu,
      folderOpener: { open: (path) => Promise.resolve(void opened.push(path)) },
    });
    apps.push(app);
    const studio = await app.start();
    const lead = clientFor(studio.url);
    const gallery = FoldersStatusSchema.parse(await lead.settings.folders()).gallery.path;

    expect(await lead.settings.openFolder({ path: gallery })).toEqual({
      opened: true,
    });
    expect(opened).toEqual([gallery]);

    expect((await refusalOf(lead.settings.openFolder({ path: 'C:\\Windows' }))).code).toBe(
      'NOT_FOUND',
    );
    expect(opened).toEqual([gallery]);
  });

  it('opens the Onart folder that holds the models and the engines, and the engines folder', async () => {
    const root = join(base, 'onart');
    const [engines, models] = [join(root, 'engines'), join(root, 'models')];
    const home = join(engines, 'comfy-v0.44.2-6203a06e');
    mkdirSync(home, { recursive: true });
    mkdirSync(models);
    const dataDir = join(base, 'data');
    mkdirSync(dataDir);
    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({ paths: { engine: home, models } }),
    );
    const opened: string[] = [];
    const app = createApp(await loadConfig({ dataDir, port: 0 }), {
      gpu: noGpu,
      folderOpener: { open: (path) => Promise.resolve(void opened.push(path)) },
    });
    apps.push(app);
    const lead = clientFor((await app.start()).url);

    await lead.settings.openFolder({ path: root });
    await lead.settings.openFolder({ path: engines });

    expect(opened).toEqual([root, engines]);
    expect((await refusalOf(lead.settings.openFolder({ path: base }))).code).toBe('NOT_FOUND');
  });
});
