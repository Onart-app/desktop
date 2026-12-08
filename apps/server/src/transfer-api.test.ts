/**
 * The `transfer` group on two studios started on port 0, each with its own data dir: the settings file and a gallery file written
 * on one and read on the other. What travels arrives whole; the keys travel only when ticked; the folders stay the other PC's; an
 * import adds beside the studio's own and changes none of its frames, workspaces, collections or library items.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { makeSampleImage } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { startFakeOpenAi } from './testing/fake-openai-server.ts';
import { noGpu } from './testing/no-gpu.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';
import type { Client } from './testing/studio-world.ts';
import type { Frame, TransferStatus, Workspace } from '@onart/contracts';

let base: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  base = mkdtempSync(join(tmpdir(), 'server-transfer-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

/** A studio on its own data dir under the test's folder, with `config` as its `config.json` (its gallery in its own folder). */
const start = async (name: string, config: Record<string, unknown> = {}) => {
  const dataDir = join(base, name);
  const gallery = join(base, `${name}-gallery`);
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(gallery, { recursive: true });
  const file = { llm: { source: 'external' }, ...config, paths: { gallery } };
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify(file));
  const app = createApp(await loadConfig({ dataDir, port: 0 }), { gpu: noGpu });
  apps.push(app);
  const studio = await app.start();
  return { client: clientFor(studio.url), dataDir, gallery };
};

const configOf = (dataDir: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf8')) as Record<string, unknown>;

/** Two pictures imported into a new project of a new workspace named `space`: the frames and their bytes. */
const pictures = async (client: Client, space: string, slug: string) => {
  const workspace = await client.workspaces.add({ name: space });
  const project = await client.projects.add({ slug, workspaceId: workspace.id });
  const png = await makeSampleImage({ format: 'png', width: 40, height: 30, seed: slug.length });
  const jpeg = await makeSampleImage({ format: 'jpeg', width: 30, height: 20, seed: 7 });
  const result = await client.frames.import({
    projectId: project.id,
    files: [
      new File([new Uint8Array(png)], 'one.png', { type: 'image/png' }),
      new File([new Uint8Array(jpeg)], 'two.jpg', { type: 'image/jpeg' }),
    ],
  });
  const frames = result.items.flatMap((item) => (item.kind === 'added' ? [item.frame] : []));
  return { workspace, project, frames };
};

/** What a frame is to the user: its picture's bytes, its vote and comment, its file's name. */
const lookOf = (frame: Frame) => ({
  bytes: readFileSync(frame.files.image.win).toString('base64'),
  vote: frame.vote ?? null,
  comment: frame.comment ?? null,
  name: frame.files.image.win.split('\\').at(-1),
});

const framesOf = async (client: Client, workspaceId: Workspace['id']): Promise<Frame[]> =>
  (await client.frames.list({ workspaceId })).items;

/** Waits for the running export or import to end and answers how. */
const ended = async (client: Client): Promise<TransferStatus> => {
  await waitFor(
    async () => (await client.transfer.status()).state !== 'running',
    'the transfer ends',
  );
  return client.transfer.status();
};

describe('the settings file', () => {
  const secrets = {
    llm: { source: 'external', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'sk-from-a-secret' },
    sourceKeys: { huggingface: 'hf_from_a_secret' },
    cloud: { fal: 'fal-from-a-secret' },
    access: { passwordHash: 'hash-from-a-secret', passwordOn: true },
  };

  it('gives the other studio the same settings and libraries, its folders and keys kept, and no key unless ticked', async () => {
    const a = await start('a', {
      ...secrets,
      previews: { sharp: true },
      storage: { trashAfterDays: 30 },
    });
    await a.client.presets.save({ kind: 'prompt', text: 'a red scarf in the wind' });
    await a.client.presets.save({ kind: 'negative', text: 'blurry hands' });
    const b = await start('b', {
      sourceKeys: { civitai: 'civ-of-b' },
      storage: { trashAfterDays: 7 },
    });
    await b.client.presets.save({ kind: 'prompt', text: 'a prompt of his own' });
    const folder = join(base, 'moved');

    const plain = await a.client.transfer.exportSettings({ folder });
    const text = readFileSync(plain.file.win).toString('latin1');
    for (const secret of [
      'sk-from-a-secret',
      'hf_from_a_secret',
      'fal-from-a-secret',
      'hash-from-a-secret',
      a.gallery,
    ]) {
      expect(text).not.toContain(secret);
    }

    const preview = await b.client.transfer.previewSettings({ file: plain.file.win });
    expect(preview.changes).toEqual(expect.arrayContaining(['previews', 'storage']));
    expect(preview.kept).toEqual(expect.arrayContaining(['paths', 'access', 'sourceKeys']));
    await b.client.transfer.importSettings({ file: plain.file.win });

    const [got, want] = [await b.client.settings.get(), await a.client.settings.get()];
    expect({ previews: got.previews, storage: got.storage }).toEqual({
      previews: want.previews,
      storage: want.storage,
    });
    const stored = configOf(b.dataDir);
    expect(stored.paths).toEqual({ gallery: b.gallery });
    expect(stored.sourceKeys).toEqual({ civitai: 'civ-of-b' });
    expect(JSON.stringify(stored)).not.toContain('from-a-secret');
    const texts = [
      ...(await b.client.presets.list({ kind: 'prompt' })),
      ...(await b.client.presets.list({ kind: 'negative' })),
    ].map((one) => one.text);
    expect(texts).toEqual(
      expect.arrayContaining(['a red scarf in the wind', 'blurry hands', 'a prompt of his own']),
    );

    const ticked = await a.client.transfer.exportSettings({ folder, secrets: true });
    expect(ticked.file.win).not.toBe(plain.file.win);
    const again = await b.client.transfer.importSettings({ file: ticked.file.win });
    expect(again.libraries.every((one) => one.added === 0)).toBe(true);
    const keyed = configOf(b.dataDir);
    expect(keyed.sourceKeys).toEqual({ civitai: 'civ-of-b', huggingface: 'hf_from_a_secret' });
    expect(JSON.stringify(keyed)).toContain('sk-from-a-secret');
    expect(JSON.stringify(keyed)).not.toContain('hash-from-a-secret');
  });

  it('keeps his one assistant server of an older config through a file without keys, and takes the server of an older file with keys', async () => {
    const his = 'http://192.168.1.40:8080/v1';
    const a = await start('a', {
      llm: {
        source: 'external',
        servers: [{ id: 'llm-1', address: 'http://127.0.0.1:9/v1', key: 'sk-of-a' }],
        active: 'llm-1',
        serversMade: 1,
      },
    });
    const b = await start('b', {
      llm: { source: 'external', baseUrl: his, apiKey: 'sk-of-b', model: 'gemma' },
    });
    const old = await start('old', {
      llm: { source: 'external', baseUrl: 'http://10.0.0.5:8080/v1', apiKey: 'sk-of-old' },
    });
    const folder = join(base, 'moved');

    const plain = await a.client.transfer.exportSettings({ folder });
    expect(readFileSync(plain.file.win).toString('latin1')).not.toContain('127.0.0.1:9');
    await b.client.transfer.importSettings({ file: plain.file.win });
    expect((await b.client.settings.get()).llm).toMatchObject({
      baseUrl: his,
      servers: [{ id: 'llm-1', address: his, keySet: true, model: 'gemma' }],
      active: 'llm-1',
    });
    expect(JSON.stringify(configOf(b.dataDir))).toContain('sk-of-b');

    // a file an older studio wrote with the keys holds its one server as `baseUrl` and `apiKey`: it comes in as the list
    const keyed = await old.client.transfer.exportSettings({ folder, secrets: true });
    await b.client.transfer.importSettings({ file: keyed.file.win });
    const address = 'http://10.0.0.5:8080/v1';
    expect((await b.client.settings.get()).llm).toMatchObject({
      baseUrl: address,
      servers: [{ id: 'llm-1', address, keySet: true }],
      active: 'llm-1',
    });
    expect(JSON.stringify(configOf(b.dataDir))).toContain('sk-of-old');
  });

  it('puts the key a change took away on no other server once an import replaced the list: its undo is refused', async () => {
    const mine = await startFakeOpenAi({ models: ['gemma'] });
    try {
      const a = await start('a', {
        llm: {
          source: 'external',
          servers: [{ id: 'llm-1', address: 'http://127.0.0.1:9/v1', key: 'sk-of-a' }],
          active: 'llm-1',
          serversMade: 1,
        },
      });
      const b = await start('b', {
        llm: {
          source: 'external',
          servers: [{ id: 'llm-1', address: mine.baseUrl, key: 'sk-before' }],
          active: 'llm-1',
          serversMade: 1,
        },
      });
      await b.client.settings.set({ llm: { serverKey: { id: 'llm-1', key: 'sk-after' } } });

      // the file's list holds another server under the same id, with its key
      const keyed = await a.client.transfer.exportSettings({
        folder: join(base, 'moved'),
        secrets: true,
      });
      await b.client.transfer.importSettings({ file: keyed.file.win });
      const undo = await refusalOf(b.client.settings.set({ llm: { restoreApiKey: true } }));

      expect(undo.code).toBe('INVALID_INPUT');
      expect(JSON.stringify(configOf(b.dataDir))).not.toContain('sk-before');
      expect(configOf(b.dataDir).llm).toMatchObject({
        servers: [{ id: 'llm-1', address: 'http://127.0.0.1:9/v1', key: 'sk-of-a' }],
      });
    } finally {
      await mine.close();
    }
  });
});

describe('the gallery file', () => {
  it('adds the same frames, pictures, workspaces, collections, votes and comments beside the studio’s own, changing none', async () => {
    const a = await start('a');
    const made = await pictures(a.client, 'Harbour', 'boats');
    const [first, second] = made.frames;
    if (first === undefined || second === undefined) {
      throw new Error('the pictures were not imported');
    }
    await a.client.frames.vote({ ids: [first.id], vote: 'like' });
    await a.client.frames.comment({ id: second.id, comment: 'the mast leans' });
    const best = await a.client.collections.add({ name: 'Best', workspaceId: made.workspace.id });
    await a.client.collections.put({ id: best.id, frameIds: [first.id] });

    const b = await start('b');
    const own = await pictures(b.client, 'Harbour', 'boats');
    await b.client.frames.vote({ ids: [own.frames[0]?.id ?? first.id], vote: 'dislike' });
    const before = (await framesOf(b.client, own.workspace.id)).map(lookOf);
    const ownCollections = await b.client.collections.list({ workspaceId: own.workspace.id });
    const ownSpaces = (await b.client.workspaces.list()).map((one) => one.id);
    await b.client.presets.save({ kind: 'prompt', text: 'a prompt of his own' });
    const ownProjects = await b.client.projects.list();
    const ownPrompts = await b.client.presets.list({ kind: 'prompt' });

    await a.client.transfer.exportGallery({ folder: join(base, 'moved') });
    const exported = await ended(a.client);
    if (exported.state !== 'done') {
      throw new Error(`the export ended ${exported.state}`);
    }
    const preview = await b.client.transfer.previewGallery({ file: exported.file.win });
    expect(preview.workspaces.find((one) => one.name === 'Harbour')?.nameTaken).toBe(true);

    await b.client.transfer.importGallery({ file: exported.file.win });
    expect((await ended(b.client)).state).toBe('done');

    expect((await framesOf(b.client, own.workspace.id)).map(lookOf)).toEqual(before);
    expect(await b.client.collections.list({ workspaceId: own.workspace.id })).toEqual(
      ownCollections,
    );
    const spaces = await b.client.workspaces.list();
    expect(ownSpaces.every((id) => spaces.some((one) => one.id === id))).toBe(true);
    const projectsNow = await b.client.projects.list();
    expect(ownProjects.map((one) => projectsNow.find((now) => now.id === one.id))).toEqual(
      ownProjects,
    );
    expect(await b.client.presets.list({ kind: 'prompt' })).toEqual(ownPrompts);
    const added = spaces.find((one) => one.name === 'Harbour 2');
    if (added === undefined) {
      throw new Error('no workspace was added beside his own');
    }
    const arrived = await framesOf(b.client, added.id);
    const sent = await framesOf(a.client, made.workspace.id);
    const byName = (list: Frame[]) =>
      list.map(lookOf).sort((x, y) => String(x.name).localeCompare(String(y.name)));
    expect(byName(arrived)).toEqual(byName(sent));
    for (const frame of arrived) {
      expect(frame.files.image.win.startsWith(b.gallery)).toBe(true);
      const sidecar = JSON.parse(readFileSync(frame.files.sidecar.win, 'utf8')) as Frame;
      expect(sidecar.files.image.win).toBe(frame.files.image.win);
    }
    const collections = await b.client.collections.list({ workspaceId: added.id });
    expect(collections.find((one) => one.name === 'Best')?.count).toBe(1);
  });

  it('leaves the studio as it was when the copy fails halfway: no row, no file, no folder', async () => {
    const a = await start('a');
    const made = await pictures(a.client, 'Harbour', 'boats');
    await a.client.transfer.exportGallery({ folder: join(base, 'moved') });
    const exported = await ended(a.client);
    if (exported.state !== 'done') {
      throw new Error(`the export ended ${exported.state}`);
    }
    // the picture stored last in the file is damaged, so the pictures before it are copied first
    const zip = readFileSync(exported.file.win);
    const last = Math.max(
      ...made.frames.map((frame) => zip.indexOf(readFileSync(frame.files.image.win))),
    );
    zip[last + 64] = (zip[last + 64] ?? 0) ^ 0xff;
    writeFileSync(exported.file.win, zip);

    const b = await start('b');
    await pictures(b.client, 'Logos', 'marks');
    const before = {
      spaces: await b.client.workspaces.list(),
      projects: await b.client.projects.list(),
      files: readdirSync(b.gallery, { recursive: true }).sort(),
    };
    await b.client.transfer.importGallery({ file: exported.file.win });
    expect(await ended(b.client)).toMatchObject({ state: 'failed', cause: 'format' });
    expect({
      spaces: await b.client.workspaces.list(),
      projects: await b.client.projects.list(),
      files: readdirSync(b.gallery, { recursive: true }).sort(),
    }).toEqual(before);
  });

  it('leaves out a frame whose picture is gone and counts it in the result', async () => {
    const a = await start('a');
    const made = await pictures(a.client, 'Harbour', 'boats');
    const [gone] = made.frames;
    if (gone === undefined) {
      throw new Error('the pictures were not imported');
    }
    rmSync(gone.files.image.win);

    await a.client.transfer.exportGallery({ folder: join(base, 'moved') });
    const exported = await ended(a.client);
    expect(exported).toMatchObject({ state: 'done', frames: made.frames.length - 1, skipped: 1 });
  });

  it('refuses a file that is no gallery before it writes anything', async () => {
    const a = await start('a');
    const settings = await a.client.transfer.exportSettings({ folder: join(base, 'moved') });
    const refusal = await refusalOf(a.client.transfer.importGallery({ file: settings.file.win }));
    expect(refusal).toMatchObject({ code: 'INVALID_INPUT', data: { reason: 'format' } });
    expect((await a.client.transfer.status()).state).toBe('idle');
  });
});
