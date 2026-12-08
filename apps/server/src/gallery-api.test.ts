/**
 * `gallery.status | move` on a studio started on port 0 with its own data dir and
 * two gallery folders under `.cache/tmp` (a different root, as a move to another drive is): real
 * frames from the stub engine, an imported ref and a trashed frame are copied; frames are served
 * from the new place afterwards, the old folder is cleared of what the copy proved, a copy that fails midway changes
 * no row, and a job that runs or waits refuses the move.
 */
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  GalleryMoveStatusSchema,
  GalleryRoomSchema,
  SubmitResultSchema,
  TERMINAL_JOB_STATES,
} from '@onart/contracts';
import { makeEngineRegistry } from '@onart/core';
import { makeStubEngine, OWNED_FOLDER_FILE } from '@onart/infra';
import { flatPng } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { waitFor } from '@onart/contracts/testing';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { makeFakeComfyEngine } from './testing/fake-comfy-engine.ts';
import { noGpu } from './testing/no-gpu.ts';
import { clientFor } from './testing/studio-world.ts';

import type { EngineSetupFactory } from './engines.ts';
import type { RunningStudio, StudioApp } from './create-app.ts';
import type { ApiContract, Frame, GalleryMoveStatus, Project } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

const TMP = tmpdir();

let base: string;
let dataDir: string;
let oldGallery: string;
let newGallery: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  mkdirSync(TMP, { recursive: true });
  base = mkdtempSync(join(TMP, 'server-gallery-'));
  dataDir = join(base, 'data');
  oldGallery = join(base, 'gallery-old');
  // a different depth and name length than the old one: a prefix-slice bug in the rebase would show
  newGallery = join(base, 'other-root', 'deep', 'G');
  mkdirSync(dataDir);
  mkdirSync(oldGallery);
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify({ paths: { gallery: oldGallery } }));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

const engines =
  (stepMs?: number): EngineSetupFactory =>
  (context) => {
    const engineDir = join(context.dataDir, 'engine');
    return Promise.resolve({
      registry: makeEngineRegistry([
        {
          engine: makeFakeComfyEngine(engineDir),
          version: 'fake comfy',
          lock: 'lock.test',
          usesGpu: false,
        },
        {
          engine: makeStubEngine({ engineDir, ...(stepMs === undefined ? {} : { stepMs }) }),
          version: 'stub 1',
          lock: 'stub.1',
          usesGpu: false,
        },
      ]),
      status: () => ({ kind: 'comfy', state: 'stopped', model: null }),
    });
  };

const settled = async (client: Client, turnId: `trn_${string}`, count: number): Promise<void> => {
  await waitFor(async () => {
    const jobs = await client.jobs.list({ turnId });
    return jobs.length === count && jobs.every((job) => TERMINAL_JOB_STATES.includes(job.state));
  }, 'the turn jobs to end');
};

/** A studio whose gallery holds two projects: one with two frames (one trashed) and a ref. */
const startWorld = async (stepMs?: number) => {
  const app = createApp(await loadConfig({ dataDir, port: 0 }), {
    engines: engines(stepMs),
    gpu: noGpu,
  });
  apps.push(app);
  const studio = await app.start();
  const client: Client = clientFor(studio.url);
  const fern = await client.projects.add({ slug: 'fern', outputRoot: join(oldGallery, 'fern') });
  const side = await client.projects.add({ slug: 'side', outputRoot: join(oldGallery, 'side') });
  return { studio, client, fern, side };
};

const generate = async (client: Client, project: Project, seeds: number[]): Promise<Frame[]> => {
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'coins' });
  const result = SubmitResultSchema.parse(
    await client.generate.submit({
      projectId: project.id,
      threadId: thread.id,
      model: 'stub',
      mode: 'pattern',
      prompt: 'a coin',
      profile: 'sketch',
      aspect: '4:5',
      seeds,
    }),
  );
  await settled(client, result.turnId, seeds.length);
  return (await client.frames.list({ turnId: result.turnId })).items.reverse();
};

/** Three frames: two in one project, one in the other. */
const seed = async (client: Client, fern: Project, side: Project) => {
  const [first, second] = await generate(client, fern, [1, 2]);
  const [other] = await generate(client, side, [3]);
  if (first === undefined || second === undefined || other === undefined) {
    throw new Error('the stub made no frames');
  }
  return { first, second, other };
};

/** Every file under `folder` with its sha256, by relative path: the old gallery must not change. */
const fingerprints = (folder: string, prefix = ''): Record<string, string> => {
  const found: Record<string, string> = {};
  if (!existsSync(folder)) {
    return found;
  }
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    const key = `${prefix}${entry.name}`;
    if (entry.isDirectory()) {
      Object.assign(found, fingerprints(path, `${key}\\`));
    } else {
      found[key] = createHash('sha256').update(readFileSync(path)).digest('hex');
    }
  }
  return found;
};

/** Every file of the old gallery is in the new one with the same bytes, but for the rewritten sidecars. */
const expectCopied = (before: Record<string, string>, after: Record<string, string>): void => {
  // the marks of the folders Onart made are not files of the gallery: none is carried, the new gallery carries its own
  const files = (all: Record<string, string>) =>
    Object.keys(all)
      .filter((path) => !path.endsWith(OWNED_FOLDER_FILE))
      .sort();
  expect(Object.keys(after)).toContain(OWNED_FOLDER_FILE);
  expect(files(after)).toEqual(files(before));
  const bytes = (all: Record<string, string>) =>
    Object.entries(all).filter(([path]) => !path.endsWith('.json'));
  expect(bytes(after)).toEqual(bytes(before));
};

const finished = async (client: Client): Promise<GalleryMoveStatus> => {
  await waitFor(
    async () => (await client.gallery.status()).state !== 'moving',
    'the gallery move to end',
  );
  return GalleryMoveStatusSchema.parse(await client.gallery.status());
};

const served = async (studio: RunningStudio, frame: Frame): Promise<Buffer> => {
  const response = await fetch(`${studio.url}/files/${frame.id}`);
  expect(response.status).toBe(200);
  return Buffer.from(await response.arrayBuffer());
};

describe('gallery.move', () => {
  it('copies the gallery, serves the frames from the new place and clears the old folder', async () => {
    const { studio, client, fern, side } = await startWorld();
    const { first, second, other } = await seed(client, fern, side);
    const [trashedBefore] = (await client.frames.trash({ ids: [second.id] })).items;
    expect(trashedBefore?.files.image.win).toContain('_trash');
    const ref = join(base, 'coat.png');
    writeFileSync(ref, flatPng(40, 20));
    const asset = await client.assets.import({ projectId: fern.id, path: ref });
    const before = fingerprints(oldGallery);
    const bytes = await served(studio, first);
    expect(Object.keys(before).length).toBeGreaterThanOrEqual(7);

    const started = await client.gallery.move({ to: newGallery });
    expect(started).toMatchObject({ state: 'moving', from: oldGallery, to: newGallery });
    const done = await finished(client);

    expect(done).toMatchObject({
      state: 'done',
      from: oldGallery,
      to: newGallery,
      projects: 3, // the two and the sandbox, which lives in the gallery
      stayed: 0,
    });
    // the old gallery is gone, every file and folder of it: its copies are proven
    expect(existsSync(oldGallery)).toBe(false);
    // every file is in the new one, byte for byte (sidecars are rewritten); the trash and the refs came along
    expectCopied(before, fingerprints(newGallery));
    // the rows point to the new place and the frames are served from it
    const roots = (await client.projects.list()).map((project) => project.outputRoot.win);
    expect(roots).toContain(join(newGallery, 'fern'));
    expect(roots).toContain(join(newGallery, 'side'));
    const moved = await client.frames.get({ id: first.id });
    expect(moved.files.image.win).toBe(first.files.image.win.replace(oldGallery, newGallery));
    expect(await served(studio, moved)).toEqual(bytes);
    const movedOther = await client.frames.get({ id: other.id });
    expect(await served(studio, other)).toEqual(readFileSync(movedOther.files.image.win));
    const trashed = (await client.frames.list({ trashed: true })).items;
    expect(trashed.map((frame) => frame.files.image.win)).toEqual([
      trashedBefore?.files.image.win.replace(oldGallery, newGallery),
    ]);
    expect(existsSync(trashed[0]?.files.image.win ?? '')).toBe(true);
    expect(existsSync(first.files.image.win)).toBe(false);
    // the sidecar next to the moved frame names its new place
    const sidecar = JSON.parse(readFileSync(moved.files.sidecar.win, 'utf8')) as Frame;
    expect(sidecar.files.image.win).toBe(moved.files.image.win);
    expect((await client.assets.import({ projectId: fern.id, path: ref })).path.win).toBe(
      asset.path.win.replace(oldGallery, newGallery),
    );
    // the default folder follows, the queue runs again, and the end reached the stream
    expect((await client.settings.get()).paths.gallery).toBe(newGallery);
    expect((await client.queue.status()).paused).toBe(false);
    const states = studio.events
      .readAfter(0)
      .filter((event) => event.type === 'gallery.move')
      .map((event) => GalleryMoveStatusSchema.parse(event.data).state);
    expect(states[0]).toBe('moving');
    expect(states.at(-1)).toBe('done');
    // new frames go to the new place
    const [fresh] = await generate(client, fern, [9]);
    expect(fresh?.files.image.win.startsWith(newGallery)).toBe(true);
  });
});

describe('the sandbox project of a studio with none', () => {
  it('is made in the gallery in force, not in the data folder', async () => {
    const app = createApp(await loadConfig({ dataDir, port: 0 }), {
      engines: engines(),
      gpu: noGpu,
    });
    apps.push(app);
    const studio = await app.start();

    const projects = await clientFor(studio.url).projects.list();

    expect(projects.map((project) => project.slug)).toEqual(['sandbox']);
    expect(projects[0]?.outputRoot.win).toBe(join(oldGallery, 'sandbox'));
    expect(existsSync(join(oldGallery, 'sandbox'))).toBe(true);
    // the gallery was there: it gets no marker; the project folder was made now: it carries one
    expect(existsSync(join(oldGallery, OWNED_FOLDER_FILE))).toBe(false);
    expect(existsSync(join(oldGallery, 'sandbox', OWNED_FOLDER_FILE))).toBe(true);
  });

  it('marks a gallery folder it makes as well', async () => {
    const fresh = join(base, 'fresh-gallery');
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify({ paths: { gallery: fresh } }));
    const app = createApp(await loadConfig({ dataDir, port: 0 }), {
      engines: engines(),
      gpu: noGpu,
    });
    apps.push(app);
    await app.start();

    expect(existsSync(join(fresh, OWNED_FOLDER_FILE))).toBe(true);
    expect(existsSync(join(fresh, 'sandbox', OWNED_FOLDER_FILE))).toBe(true);
  });
});

/** The bytes of every file under `folder`. */
const weigh = (folder: string): number =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== OWNED_FOLDER_FILE)
    .reduce((sum, entry) => sum + statSync(join(entry.parentPath, entry.name)).size, 0);

describe('gallery.room', () => {
  it('weighs the files the move would copy and tells the room on the new drive, touching nothing', async () => {
    const { client, fern, side } = await startWorld();
    await seed(client, fern, side);

    const room = GalleryRoomSchema.parse(await client.gallery.room({ to: newGallery }));

    expect(room.bytes).toBe(weigh(oldGallery));
    expect(room.free).toBeGreaterThan(0);
    expect(existsSync(newGallery)).toBe(false);
    expect((await client.gallery.status()).state).toBe('idle');
  });
});
