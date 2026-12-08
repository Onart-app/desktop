/**
 * `storage.usage`, `storage.emptyTrash` and the `storage.trashAfterDays` setting on a studio started on port 0 with its own data dir
 * and a walker that stands for the disk: the count runs in the background from the start, the read answers from it, an agent reads the
 * same facts and is refused the emptying, and the period the user sets is kept in `config.json` and forgotten when set back to never.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLIENT_HEADER, StorageUsageSchema } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { makeFakeDiskWalker, makeFakeDriveProbe } from '@onart/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { noGpu } from './testing/no-gpu.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';

let base: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  base = mkdtempSync(join(tmpdir(), 'server-storage-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

/** A studio on its own data dir; it counts the disk only when the test gives it a walker, as a studio started with `--port` does. */
const start = async (walker?: ReturnType<typeof makeFakeDiskWalker>) => {
  const drive = base.slice(0, 2).toUpperCase();
  const app = createApp(await loadConfig({ dataDir: base, port: 0 }), {
    gpu: noGpu,
    ...(walker === undefined
      ? {}
      : {
          storage: {
            walker,
            drives: makeFakeDriveProbe({ [drive]: { totalBytes: 1_000_000, freeBytes: 250_000 } }),
          },
        }),
  });
  apps.push(app);
  const studio = await app.start();
  return { studio, drive, lead: clientFor(studio.url) };
};

describe('storage.usage', () => {
  it('answers from the count the studio makes in the background, with the drive’s room, and an agent reads the same', async () => {
    const cache = join(base, 'cache');
    const { studio, drive, lead } = await start(
      makeFakeDiskWalker({ [cache]: { bytes: 700, files: 7, complete: true } }),
    );

    await waitFor(
      async () =>
        (await lead.storage.usage()).places.find((place) => place.path === cache)?.bytes === 700,
      'the cache is counted',
    );
    const usage = StorageUsageSchema.parse(await lead.storage.usage());

    expect(usage.places.find((place) => place.path === cache)).toMatchObject({
      kind: 'cache',
      drive,
      readOnly: false,
      state: 'counted',
    });
    expect(usage.drives.find((one) => one.drive === drive)).toMatchObject({
      totalBytes: 1_000_000,
      freeBytes: 250_000,
      onartBytes: 700,
    });
    // the count's answer and its announcement are two steps: the event may land a turn after the answer reads counted
    await waitFor(
      () => studio.events.readAfter(0).some((event) => event.type === 'storage.changed'),
      'the count is announced',
    );
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    expect((await agent.storage.usage()).kinds).toEqual(usage.kinds);
  });
});

describe('engine builds in the rows', () => {
  /** A studio whose engines folder is `engines` under the test's folder: the home in force, a build of ours aside, a `.part` work folder. */
  const startWithBuilds = async () => {
    const engines = join(base, 'engines');
    const folder = (name: string) => join(engines, name);
    mkdirSync(folder('comfy'), { recursive: true });
    mkdirSync(folder('llama'), { recursive: true });
    mkdirSync(folder('llama-b11000'), { recursive: true });
    writeFileSync(join(folder('llama-b11000'), '.onart-llama.json'), '{"build":11000}\n');
    mkdirSync(folder('llama-b12000.part'), { recursive: true });
    // the wheels a stopped install of the home in force kept
    const wheels = join(folder('comfy'), 'cache', 'tmp', 'wheels');
    mkdirSync(wheels, { recursive: true });
    writeFileSync(join(wheels, 'torch.whl'), 'wheel');
    const walker = makeFakeDiskWalker({
      ...Object.fromEntries(
        ['comfy', 'llama', 'llama-b11000', 'llama-b12000.part'].map((name) => [
          folder(name),
          { bytes: 100, files: 1, complete: true },
        ]),
      ),
      [wheels]: { bytes: 50, files: 1, complete: true },
    });
    const layout = {
      ...runtimeLayout(),
      engineHome: () => folder('comfy'),
      enginesDir: () => engines,
    };
    const drive = base.slice(0, 2).toUpperCase();
    const app = createApp(await loadConfig({ dataDir: base, port: 0 }, layout), {
      gpu: noGpu,
      layout,
      storage: { walker, drives: makeFakeDriveProbe({ [drive]: { totalBytes: 9, freeBytes: 9 } }) },
    });
    apps.push(app);
    const studio = await app.start();
    const lead = clientFor(studio.url);
    await waitFor(async () => (await lead.storage.usage()).items.length === 5, 'the rows are cut');
    return { studio, lead, folder, wheels };
  };

  it('reads the build in force and llama.cpp’s as in use, an old build of ours as free, a work folder as updating', async () => {
    const { lead } = await startWithBuilds();

    const { items } = await lead.storage.usage();

    expect(
      Object.fromEntries(items.map((item) => [item.label, item.free?.via ?? item.lock])),
    ).toEqual({
      comfy: 'in-use',
      llama: 'in-use',
      'llama-b11000': 'engine-build',
      'llama-b12000.part': 'updating',
      wheels: 'engine-cache',
    });
  });

  it('lists the wheels of a stopped install as a cache that the user deletes', async () => {
    const { lead, wheels } = await startWithBuilds();
    const row = (await lead.storage.usage()).items.find((item) => item.label === 'wheels');

    const removed = await lead.storage.removeBuild({ key: row?.key ?? '' });

    expect(row).toMatchObject({ kind: 'cache', bytes: 50 });
    expect(removed.freedBytes).toBe(50);
    expect(existsSync(wheels)).toBe(false);
  });

  it('removes a free build for the user, refuses the one in force and a work folder, and refuses an agent', async () => {
    const { studio, lead, folder } = await startWithBuilds();
    const { items } = await lead.storage.usage();
    const key = (label: string) => items.find((item) => item.label === label)?.key ?? '';

    const removed = await lead.storage.removeBuild({ key: key('llama-b11000') });
    const inUse = await refusalOf(lead.storage.removeBuild({ key: key('comfy') }));
    const part = await refusalOf(lead.storage.removeBuild({ key: key('llama-b12000.part') }));
    const agent = await refusalOf(
      clientFor(studio.url, { [CLIENT_HEADER]: 'cli' }).storage.removeBuild({ key: key('llama') }),
    );

    expect(removed.kept).toEqual({ files: 0, bytes: 0 });
    expect(existsSync(folder('llama-b11000'))).toBe(false);
    expect([inUse.code, part.code, agent.code]).toEqual(['CONFLICT', 'CONFLICT', 'FORBIDDEN']);
    expect(agent.data).toEqual({ procedure: 'storage.removeBuild' });
    expect(existsSync(folder('comfy'))).toBe(true);
    expect(existsSync(folder('llama-b12000.part'))).toBe(true);
  });
});

describe('the sweep at the start', () => {
  it('removes an old build and a crash’s work folder in the background, the studio answering before it ends, and leaves the build in force', async () => {
    const engines = join(base, 'engines');
    const folder = (name: string) => join(engines, name);
    for (const name of ['comfy', 'llama', 'llama-b11000', 'llama-b12000.part']) {
      mkdirSync(folder(name), { recursive: true });
    }
    writeFileSync(join(folder('llama-b11000'), '.onart-llama.json'), '{"build":11000}\n');
    const asked: string[] = [];
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve; // the removal of the old build is held until the test lets it go
    });
    const layout = {
      ...runtimeLayout(),
      engineHome: () => folder('comfy'),
      enginesDir: () => engines,
      // the scratch places are the swept ones: this test's own, never the tree's
      scratch: () => ({
        tmp: join(base, 'scratch', 'tmp'),
        compileCache: join(base, 'scratch', 'cc'),
      }),
    };
    const drive = base.slice(0, 2).toUpperCase();
    const app = createApp(await loadConfig({ dataDir: base, port: 0 }, layout), {
      gpu: noGpu,
      layout,
      storage: {
        walker: makeFakeDiskWalker({}),
        drives: makeFakeDriveProbe({ [drive]: { totalBytes: 9, freeBytes: 9 } }),
        sweepAtStart: true,
        remover: async (path) => {
          asked.push(path);
          await held;
          return { files: 0, bytes: 0 };
        },
      },
    });
    apps.push(app);
    const studio = await app.start();
    const lead = clientFor(studio.url);

    await waitFor(() => asked.length > 0 && !existsSync(folder('llama-b12000.part')), 'the sweep');
    const answered = await lead.storage.usage(); // the studio answers while the removal is still held
    release();

    expect(answered.measuredAt).toBeDefined();
    expect(asked).toEqual([folder('llama-b11000')]);
    expect(existsSync(folder('comfy'))).toBe(true);
    expect(existsSync(folder('llama'))).toBe(true);
  });
});

describe('storage.emptyTrash', () => {
  it('empties the trashes for the user and is refused to an agent as the user’s', async () => {
    const { studio, lead } = await start();

    expect(await lead.storage.emptyTrash()).toEqual({ purged: 0, left: 0 });
    // a studio with no walker counts nothing: its usage is empty, never a figure it did not measure
    expect(await lead.storage.usage()).toMatchObject({ places: [], drives: [], measuredAt: null });

    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const refusal = await refusalOf(agent.storage.emptyTrash());
    expect(refusal.code).toBe('FORBIDDEN');
    expect(refusal.data).toEqual({ procedure: 'storage.emptyTrash' });
  });
});

describe('storage.trashAfterDays', () => {
  it('is kept in config.json as a departure and read live, and forgotten when set back to never', async () => {
    const { lead } = await start();
    const stored = (): unknown =>
      (JSON.parse(readFileSync(join(base, 'config.json'), 'utf8')) as { storage?: unknown })
        .storage;

    expect((await lead.settings.get()).storage).toEqual({ trashAfterDays: null });
    expect((await lead.settings.set({ storage: { trashAfterDays: 30 } })).storage).toEqual({
      trashAfterDays: 30,
    });
    expect(stored()).toEqual({ trashAfterDays: 30 });

    await lead.settings.set({ storage: { trashAfterDays: null } });

    expect((await lead.settings.get()).storage).toEqual({ trashAfterDays: null });
    expect(stored()).toBeUndefined();
  });
});
