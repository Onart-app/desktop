/**
 * The frame procedures over a real studio on port 0 (`testing/projects-world.ts`: the stub engine, its own data dir, the
 * output roots under `.cache/tmp`): `frames.trash | restore | move | purge | import` and `assets.upload` act on real files
 * (the PNG and its sidecar, the previews, the user's own stray files) and announce what they did. What each rule decides
 * (names, refusals, journals, undo, the lock) is core's and infra's tests; the remote guard is in `phone-guard-api.test.ts`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FrameSidecarSchema, ImportRefusedSchema, RPC_PREFIX } from '@onart/contracts';
import { OWNED_FOLDER_FILE } from '@onart/infra';
import { makeSampleImage } from '@onart/infra/testing';
import { isDefinedError, safe } from '@orpc/client';
import { describe, expect, it } from 'vitest';

import { phoneClient } from './testing/phone-client.ts';
import { generate, useProjectsWorld } from './testing/projects-world.ts';

import type { Client } from './testing/studio-world.ts';
import type { ORPCError } from '@orpc/client';
import type { FramesImportResult, ImportedFrame, Project } from '@onart/contracts';

const world = useProjectsWorld();
const { start } = world;

const there = (path: string | undefined): boolean => existsSync(path ?? '');
const thumbs = (): string[] => readdirSync(join(world.dataDir, 'cache', 'thumbs')).sort();

const sandboxOf = async (client: Client): Promise<Project> => {
  const found = (await client.projects.list()).find((one) => one.slug === 'sandbox');
  if (found === undefined) {
    throw new Error('no sandbox project');
  }
  return found;
};

describe('frames.trash and frames.restore', () => {
  it('moves the files to _trash and back, hides trashed frames and announces both', async () => {
    const { studio, client } = await start();
    const [first, second] = await generate(client, await sandboxOf(client), [1, 2]);
    if (first === undefined || second === undefined) {
      throw new Error('the stub made no frames');
    }
    const image = first.files.image.win;
    const sidecar = first.files.sidecar.win;
    const bytes = readFileSync(image);
    const sidecarText = readFileSync(sidecar, 'utf8');

    const trashed = await client.frames.trash({ ids: [first.id] });
    expect(trashed.items[0]?.status).toBe('trashed');
    expect(there(image) || there(sidecar)).toBe(false);
    const inTrash = trashed.items[0]?.files.image.win ?? '';
    expect(inTrash).toContain('\\_trash\\');
    expect(readFileSync(inTrash).equals(bytes)).toBe(true);
    expect((await client.frames.list({})).items.map((item) => item.id)).toEqual([second.id]);
    expect((await client.frames.list({ trashed: true })).items.map((item) => item.id)).toEqual([
      first.id,
    ]);

    const restored = await client.frames.restore({ ids: [first.id] });
    expect(restored.items[0]).toMatchObject({ status: 'active', files: { image: { win: image } } });
    expect(readFileSync(image).equals(bytes)).toBe(true);
    expect(readFileSync(sidecar, 'utf8')).toBe(sidecarText);
    expect(there(inTrash)).toBe(false);

    const updates = studio.events.readAfter(0).filter((event) => event.type === 'frame.updated');
    expect(updates.map((event) => event.data)).toEqual([{ ids: [first.id] }, { ids: [first.id] }]);
  });
});

describe('frames.move', () => {
  it('moves the files to the other project, rewrites the sidecar and shows the frames under a twin turn there', async () => {
    const { studio, client } = await start();
    const sandbox = await sandboxOf(client);
    const harbour = await client.projects.add({
      slug: 'harbour',
      name: 'Harbour',
      outputRoot: join(world.base, 'harbour'),
    });
    const [first, second, third] = await generate(client, sandbox, [1, 2, 3]);
    if (first === undefined || second === undefined || third === undefined) {
      throw new Error('the stub made no frames');
    }
    const feedOf = async (projectId: Project['id']): Promise<string[][]> =>
      (await client.turns.list({ projectId })).items.flatMap((item) =>
        'turn' in item ? [item.frames.map((frame) => frame.id)] : [],
      );
    const bytes = readFileSync(first.files.image.win);
    const before = studio.events.bounds()?.newest ?? 0;

    const moved = await client.frames.move({ ids: [first.id, second.id], projectId: harbour.id });

    expect(moved.items.map((item) => item.projectId)).toEqual([harbour.id, harbour.id]);
    const there2 = await client.frames.get({ id: first.id });
    expect(
      there2.files.image.win.toLowerCase().startsWith(harbour.outputRoot.win.toLowerCase()),
    ).toBe(true);
    expect(there(first.files.image.win) || there(first.files.sidecar.win)).toBe(false);
    expect(readFileSync(there2.files.image.win).equals(bytes)).toBe(true);
    expect(
      FrameSidecarSchema.parse(JSON.parse(readFileSync(there2.files.sidecar.win, 'utf8'))),
    ).toMatchObject({
      id: first.id,
      projectId: harbour.id,
      threadId: there2.threadId,
      turnId: there2.turnId,
    });
    expect(await feedOf(harbour.id)).toEqual([[second.id], [first.id]]);
    // the two requests whose frames moved stay as heads with no frame, as a request whose every frame moved always has
    expect(await feedOf(sandbox.id)).toEqual([[third.id], [], []]);
    expect(
      studio.events
        .readAfter(before)
        .map((event) => event.type)
        .filter((type) => ['turn.created', 'frame.updated', 'thread.created'].includes(type)),
    ).toEqual(['thread.created', 'turn.created', 'turn.created', 'frame.updated']);
  });
});

describe('frames between workspaces whose places on disk differ', () => {
  /** A studio with «Sandbox» in the main workspace and «Poster» in a workspace whose place is another folder altogether. */
  const twoPlaces = async () => {
    const started = await start();
    const { client } = started;
    const sandbox = await sandboxOf(client);
    const work = await client.workspaces.add({ name: 'Work' });
    await client.workspaces.setStorage({ id: work.id, root: join(world.base, 'Fern') });
    const poster = await client.projects.add({ slug: 'poster', workspaceId: work.id });
    expect(
      poster.outputRoot.win.toLowerCase().startsWith(join(world.base, 'Fern').toLowerCase()),
    ).toBe(true);
    return { ...started, sandbox, poster };
  };
  const under = (path: string, project: Project): boolean =>
    path.toLowerCase().startsWith(project.outputRoot.win.toLowerCase());

  it('moves frames into the other workspace’s project, files and sidecars with them, and back again', async () => {
    const { client, sandbox, poster } = await twoPlaces();
    const [first, second] = await generate(client, sandbox, [1, 2]);
    if (first === undefined || second === undefined) {
      throw new Error('the stub made no frames');
    }
    const bytes = readFileSync(first.files.image.win);

    const moved = await client.frames.move({ ids: [first.id], projectId: poster.id });

    expect(moved.items.map((item) => item.projectId)).toEqual([poster.id]);
    const arrived = await client.frames.get({ id: first.id });
    expect(under(arrived.files.image.win, poster)).toBe(true);
    expect(readFileSync(arrived.files.image.win).equals(bytes)).toBe(true);
    expect(there(first.files.image.win) || there(first.files.sidecar.win)).toBe(false);
    expect(
      FrameSidecarSchema.parse(JSON.parse(readFileSync(arrived.files.sidecar.win, 'utf8'))),
    ).toMatchObject({ id: first.id, projectId: poster.id });

    // «Скасувати» of the toast: the frame goes back to the folder it left
    await client.frames.move({ ids: [first.id], projectId: sandbox.id });
    const back = await client.frames.get({ id: first.id });
    expect(back.projectId).toBe(sandbox.id);
    expect(under(back.files.image.win, sandbox)).toBe(true);
    expect(there(arrived.files.image.win) || there(arrived.files.sidecar.win)).toBe(false);
    expect(readFileSync(back.files.image.win).equals(bytes)).toBe(true);
  });

  it('restores a trashed frame into the other workspace’s project and leaves nothing in the trash', async () => {
    const { client, sandbox, poster } = await twoPlaces();
    const [first] = await generate(client, sandbox, [1]);
    if (first === undefined) {
      throw new Error('the stub made no frame');
    }
    const bytes = readFileSync(first.files.image.win);
    const trashed = await client.frames.trash({ ids: [first.id] });
    const inTrash = trashed.items[0]?.files.image.win ?? '';
    expect(there(inTrash)).toBe(true);

    const restored = await client.frames.restore({ ids: [first.id], projectId: poster.id });

    expect(restored.items[0]).toMatchObject({ status: 'active', projectId: poster.id });
    const arrived = await client.frames.get({ id: first.id });
    expect(under(arrived.files.image.win, poster)).toBe(true);
    expect(readFileSync(arrived.files.image.win).equals(bytes)).toBe(true);
    expect(there(inTrash)).toBe(false);
    expect(there(first.files.image.win)).toBe(false);
    expect(
      FrameSidecarSchema.parse(JSON.parse(readFileSync(arrived.files.sidecar.win, 'utf8'))),
    ).toMatchObject({ id: first.id, projectId: poster.id });
  });
});

describe('frames.purge { active: true } (Shift deletes for good)', () => {
  it('trashes a live frame and deletes its files and previews in one call, leaving its neighbour alone', async () => {
    const { studio, client } = await start();
    const [first, second] = await generate(client, await sandboxOf(client), [1, 2]);
    if (first === undefined || second === undefined) {
      throw new Error('the stub made no frames');
    }
    for (const frame of [first, second]) {
      await (await fetch(`${studio.url}/files/${frame.id}?w=256`)).arrayBuffer();
    }

    expect(await client.frames.purge({ ids: [first.id], active: true })).toEqual({
      purged: 1,
      ids: [first.id],
    });

    expect(await client.frames.get({ id: first.id })).toMatchObject({ status: 'purged' });
    expect(there(first.files.image.win) || there(first.files.sidecar.win)).toBe(false);
    expect(thumbs()).toEqual([`${second.id}_256.webp`]);
    expect([second.files.image.win, second.files.sidecar.win].every(there)).toBe(true);
    expect(await client.frames.get({ id: second.id })).toMatchObject({ status: 'active' });
  });
});

const fileOf = (bytes: Uint8Array, name: string, type = 'image/png'): File =>
  new File([new Uint8Array(bytes)], name, { type });

const addedFrames = (result: FramesImportResult): ImportedFrame[] =>
  result.items.flatMap((item) => {
    if (item.kind !== 'added') {
      return [];
    }
    if (item.frame.origin !== 'imported') {
      throw new Error('an upload made a generated frame');
    }
    return [item.frame];
  });

/** A PNG with alpha, a JPEG and a WebP imported into the sandbox: the frames, the bytes and the names they must be stored under. */
const importSamples = async (client: Client) => {
  const sandbox = await sandboxOf(client);
  const png = await makeSampleImage({ format: 'png', width: 120, height: 80, alpha: true });
  const jpeg = await makeSampleImage({ format: 'jpeg', width: 90, height: 60, seed: 3 });
  const webp = await makeSampleImage({ format: 'webp', width: 64, height: 48, alpha: true });
  const result = await client.frames.import({
    projectId: sandbox.id,
    files: [
      fileOf(png, 'My coat.PNG'),
      fileOf(jpeg, 'Photo 1.JPG', 'image/jpeg'),
      fileOf(webp, 'shot.webp', 'image/webp'),
    ],
  });
  const frames = addedFrames(result);
  return {
    result,
    root: sandbox.outputRoot.win,
    samples: [
      { frame: frames[0], stored: 'My coat.png', type: 'image/png', bytes: png },
      { frame: frames[1], stored: 'Photo 1.jpg', type: 'image/jpeg', bytes: jpeg },
      { frame: frames[2], stored: 'shot.webp', type: 'image/webp', bytes: webp },
    ],
  };
};

describe('frames.import and assets.upload', () => {
  it('stores pictures as they came, the bytes untouched, with a sidecar each', async () => {
    const { client } = await start();

    const { result, root, samples } = await importSamples(client);

    expect(result.turnId).not.toBeNull();
    expect(samples[0]?.frame).toMatchObject({
      origin: 'imported',
      mode: 'import',
      status: 'active',
      width: 120,
      height: 80,
      transparent: true,
      upload: { name: 'My coat.PNG', format: 'png', bytes: samples[0]?.bytes.length },
    });
    for (const { frame, stored, bytes } of samples) {
      expect(frame?.files.image.win).toBe(join(root, stored));
      expect(readFileSync(frame?.files.image.win ?? '').equals(bytes)).toBe(true);
      expect(
        FrameSidecarSchema.parse(JSON.parse(readFileSync(frame?.files.sidecar.win ?? '', 'utf8'))),
      ).toMatchObject({ origin: 'imported', id: frame?.id });
    }
  });

  it('serves each original with its own type, nosniff and the stored name, and a WebP as a PNG on request', async () => {
    const { studio, client } = await start();
    const { samples } = await importSamples(client);

    for (const { frame, type, stored, bytes } of samples) {
      const response = await fetch(`${studio.url}/files/${frame?.id ?? ''}`);
      expect(response.headers.get('content-type')).toBe(type);
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      if (/^[\x20-\x7e]+$/.test(stored)) {
        expect(response.headers.get('content-disposition')).toContain(stored);
      }
      expect(Buffer.from(await response.arrayBuffer()).equals(bytes)).toBe(true);
    }
    const asPng = await fetch(`${studio.url}/files/${samples[2]?.frame?.id ?? ''}?format=png`);
    expect(asPng.headers.get('content-type')).toBe('image/png');
    expect(
      Buffer.from(await asPng.arrayBuffer())
        .subarray(1, 4)
        .toString('latin1'),
    ).toBe('PNG');
  });

  it('stores an uploaded ref in .onart/refs under its hash, once', async () => {
    const { client } = await start();
    const sandbox = await sandboxOf(client);
    const png = await makeSampleImage({ format: 'png', width: 64, height: 48, seed: 2 });

    const asset = await client.assets.upload({
      projectId: sandbox.id,
      file: fileOf(png, 'coat.png'),
    });
    const again = await client.assets.upload({
      projectId: sandbox.id,
      file: fileOf(png, 'other name.png'),
    });

    expect(asset).toMatchObject({ projectId: sandbox.id, name: 'coat.png', format: 'png' });
    expect(asset.path.win).toBe(
      join(sandbox.outputRoot.win, '.onart', 'refs', `${asset.sha256}.png`),
    );
    expect(readFileSync(asset.path.win).equals(png)).toBe(true);
    expect(again.id).toBe(asset.id);
    expect(readdirSync(join(sandbox.outputRoot.win, '.onart', 'refs'))).toEqual([
      `${asset.sha256}.png`,
    ]);
  });

  it('takes a 120 MiB file to the decoder, which refuses these bytes as a format, not as too large', async () => {
    const { client } = await start();
    const sandbox = await sandboxOf(client);

    const result = await client.frames.import({
      projectId: sandbox.id,
      files: [fileOf(new Uint8Array(120 * 1024 * 1024), 'big.png')],
    });

    expect(result.items).toEqual([{ kind: 'refused', name: 'big.png', reason: 'format' }]);
  });

  it('refuses a body over the call cap as INVALID_INPUT with the typed reason too-large', async () => {
    const { client } = await start();
    const sandbox = await sandboxOf(client);
    const big = new Uint8Array(125 * 1024 * 1024);

    const { error } = await safe(
      client.frames.import({
        projectId: sandbox.id,
        files: [fileOf(big, 'a.png'), fileOf(big, 'b.png')],
      }),
    );

    expect(isDefinedError(error)).toBe(true);
    const failure = error as ORPCError<string, unknown>;
    expect(failure.code).toBe('INVALID_INPUT');
    expect(ImportRefusedSchema.parse(failure.data)).toEqual({ reason: 'too-large' });
    expect(readdirSync(sandbox.outputRoot.win)).toEqual([OWNED_FOLDER_FILE]);
  });

  it('refuses a multipart POST without the client header (a forged cross-site form)', async () => {
    const { studio, client } = await start();
    const sandbox = await sandboxOf(client);
    const form = new FormData();
    form.set('data', JSON.stringify({ json: { projectId: sandbox.id } }));

    const response = await fetch(`${studio.url}${RPC_PREFIX}/frames/import`, {
      method: 'POST',
      body: form,
    });

    expect(response.status).toBe(400);
    expect(((await response.json()) as { code: string }).code).toBe('INVALID_INPUT');
    expect(readdirSync(sandbox.outputRoot.win)).toEqual([OWNED_FOLDER_FILE]);
  });

  it('is open to a phone: a non-loopback Host may import and upload, while assets.import stays PC-only', async () => {
    const { studio, client } = await start();
    const sandbox = await sandboxOf(client);
    const tailnet = 'pc.tailnet.ts.net';
    await client.settings.set({ network: { allowedHosts: [tailnet] } });
    const phone = phoneClient(studio.port, tailnet);

    const imported = await phone.frames.import({
      projectId: sandbox.id,
      files: [fileOf(await makeSampleImage({ format: 'png', seed: 11 }), 'from-phone.png')],
    });
    const uploaded = await phone.assets.upload({
      projectId: sandbox.id,
      file: fileOf(await makeSampleImage({ format: 'jpeg', seed: 12 }), 'ref.jpg', 'image/jpeg'),
    });
    const { error } = await safe(
      phone.assets.import({ projectId: sandbox.id, path: 'C:\\Windows\\win.png' }),
    );

    expect(imported.items).toMatchObject([{ kind: 'added' }]);
    expect(uploaded.format).toBe('jpeg');
    expect(error).toMatchObject({ code: 'FORBIDDEN' });
  });
});
