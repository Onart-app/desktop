/**
 * `projects.rename | delete | pin | relocate` on a studio started on port 0 with its own data dir and its output roots under
 * `.cache/tmp`: real frames from the stub engine, an imported ref and previews. A delete removes exactly the files its
 * rows name, keeps the user's own file and its folder and another project's files, and frees the slug. The rules behind
 * (names, busy, the root named as the slug, a shared `_refs` file, the order) are core's and infra's tests; the remote
 * guard (PC-only) is in `phone-guard-api.test.ts`.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, relative } from 'node:path';

import { DEFAULT_PROJECT_NAME } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { OWNED_FOLDER_FILE } from '@onart/infra';
import { flatPng } from '@onart/infra/testing';
import { generate, useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';

import type { Client } from './testing/studio-world.ts';

const studioWorld = useProjectsWorld();
const { start } = studioWorld;

const thumbs = (): string[] => readdirSync(join(studioWorld.dataDir, 'cache', 'thumbs')).sort();
const there = (path: string): boolean => existsSync(path);

/** Two projects: `fern` (two frames, one trashed, an imported ref, previews) and `side` (one frame). */
const world = async (client: Client, studioUrl: string, fernRoot: string) => {
  const fern = await client.projects.add({ slug: 'fern', outputRoot: fernRoot });
  const side = await client.projects.add({
    slug: 'side',
    outputRoot: join(studioWorld.base, 'gallery', 'side'),
  });
  const [first, second] = await generate(client, fern, [1, 2]);
  const [other] = await generate(client, side, [3]);
  if (first === undefined || second === undefined || other === undefined) {
    throw new Error('the stub made no frames');
  }
  const [trashed] = (await client.frames.trash({ ids: [second.id] })).items;
  if (trashed === undefined) {
    throw new Error('the frame was not trashed');
  }
  const ref = join(studioWorld.base, 'coat.png');
  writeFileSync(ref, flatPng(40, 20));
  const asset = await client.assets.import({ projectId: fern.id, path: ref });
  const sideAsset = await client.assets.import({ projectId: side.id, path: ref });
  for (const frame of [first, second, other]) {
    const preview = await fetch(`${studioUrl}/files/${frame.id}?w=256`);
    expect(preview.status).toBe(200);
    await preview.arrayBuffer();
  }
  return { fern, side, first, second: trashed, other, asset, sideAsset };
};

describe('projects.delete', () => {
  it('with ifEmpty refuses a project that holds a reference or a trashed frame, and deletes an empty one', async () => {
    const { client } = await start();
    const gallery = join(studioWorld.base, 'gallery');
    const withRef = await client.projects.add({ slug: 'ref', outputRoot: join(gallery, 'ref') });
    const ref = join(studioWorld.base, 'coat.png');
    writeFileSync(ref, flatPng(40, 20));
    const asset = await client.assets.import({ projectId: withRef.id, path: ref });
    const withFrame = await client.projects.add({ slug: 'old', outputRoot: join(gallery, 'old') });
    const [frame] = await generate(client, withFrame, [1]);
    if (frame === undefined) {
      throw new Error('the stub made no frame');
    }
    await client.frames.trash({ ids: [frame.id] });
    const empty = await client.projects.add({ slug: 'new', outputRoot: join(gallery, 'new') });

    for (const held of [withRef, withFrame]) {
      expect(await refusalOf(client.projects.delete({ id: held.id, ifEmpty: true }))).toMatchObject(
        {
          code: 'CONFLICT',
          data: { reason: 'not-empty' },
        },
      );
    }

    expect(there(asset.path.win)).toBe(true);
    await expect(client.projects.delete({ id: empty.id, ifEmpty: true })).resolves.toEqual({
      id: empty.id,
      frames: 0,
      assets: 0,
    });
    expect((await client.projects.list()).map((one) => one.slug)).toEqual(
      expect.arrayContaining(['ref', 'old']),
    );
  });

  it('gives the workspace an empty «Колекція» when its last project goes, for good or to the trash, and keeps the other workspace alone', async () => {
    const { client } = await start();
    const work = await client.workspaces.add({ name: 'Work' });
    const [made] = (await client.projects.list()).filter((one) => one.workspaceId === work.id);
    if (made === undefined) {
      throw new Error('a new workspace starts with a project');
    }

    await client.projects.delete({ id: made.id, purge: true });
    const [second] = (await client.projects.list()).filter((one) => one.workspaceId === work.id);
    expect(second).toMatchObject({ name: DEFAULT_PROJECT_NAME });
    if (second === undefined) {
      throw new Error('the workspace got an empty project');
    }
    await client.projects.delete({ id: second.id });

    const now = await client.projects.list();
    expect(now.filter((one) => one.workspaceId === work.id).map((one) => one.name)).toEqual([
      DEFAULT_PROJECT_NAME,
    ]);
    expect(now.filter((one) => one.workspaceId !== work.id).map((one) => one.slug)).toEqual([
      'sandbox',
    ]);
  });

  it("removes exactly the files its rows name, keeps its trashed frames whole for «Відновити», the user's own file and another project's files", async () => {
    const { studio, client } = await start();
    const root = join(studioWorld.base, 'gallery', 'fern');
    const w = await world(client, studio.url, root);
    const notes = join(root, 'notes.txt');
    writeFileSync(notes, 'the user put this here');
    const otherFiles = [w.other.files.image.win, w.other.files.sidecar.win, w.sideAsset.path.win];
    expect(thumbs()).toHaveLength(3);
    // the trash is the gallery's, not the project's
    expect(there(join(root, '_trash'))).toBe(false);
    expect(w.second.files.image.win).toBe(
      join(studioWorld.dataDir, 'projects', '_trash', basename(w.second.files.image.win)),
    );
    expect(there(join(root, '.onart', 'refs'))).toBe(true);
    const seen = studio.events.bounds()?.newest ?? 0;

    const result = await client.projects.delete({ id: w.fern.id, purge: true });

    expect(result).toEqual({ id: w.fern.id, frames: 1, assets: 1 });
    expect(there(w.first.files.image.win)).toBe(false);
    expect(there(w.first.files.sidecar.win)).toBe(false);
    expect(there(w.second.files.image.win)).toBe(true);
    expect(there(w.second.files.sidecar.win)).toBe(true);
    expect(there(w.asset.path.win)).toBe(false);
    expect(there(join(root, '.onart'))).toBe(false);
    expect(readdirSync(root)).toEqual([OWNED_FOLDER_FILE, 'notes.txt']);
    expect(thumbs()).toEqual([`${w.other.id}_256.webp`, `${w.second.id}_256.webp`].sort());
    // the other project: files, rows, previews
    expect(otherFiles.every(there)).toBe(true);
    expect((await client.projects.list()).map((one) => one.slug)).not.toContain('fern');
    expect((await client.frames.list({ projectId: w.side.id })).items.map((one) => one.id)).toEqual(
      [w.other.id],
    );
    expect((await refusalOf(client.frames.get({ id: w.first.id }))).code).toBe('NOT_FOUND');
    // turns.list looks the project up: a deleted one is NOT_FOUND, not an empty page
    expect((await refusalOf(client.turns.list({ projectId: w.fern.id }))).code).toBe('NOT_FOUND');
    const events = studio.events.readAfter(seen);
    expect(events.filter((event) => event.type === 'project.deleted').map((e) => e.data)).toEqual([
      result,
    ]);
    expect(
      events.filter((event) => event.type === 'frame.updated').flatMap((e) => e.data.ids),
    ).toEqual([w.first.id]);
    // the slug is free again, the folder is not: the deleted project's trashed frame still lies under it
    const again = await client.projects.add({
      slug: 'fern',
      outputRoot: join(studioWorld.base, 'gallery', 'fern-again'),
    });
    expect(again.id).not.toBe(w.fern.id);
    expect(
      await refusalOf(client.projects.add({ slug: 'other-fern', outputRoot: root })),
    ).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'root-taken' },
    });

    // the trashed frame waits in its workspace's «Кошик», named by the deleted project; «Відновити» must say where
    const trash = await client.frames.list({ workspaceId: w.fern.workspaceId, trashed: true });
    expect(trash.items.map((one) => [one.id, one.projectDeleted, one.projectName])).toEqual([
      [w.second.id, true, 'fern'],
    ]);
    expect(await refusalOf(client.frames.restore({ ids: [w.second.id] }))).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'source-gone', ids: [w.second.id] },
    });
    const [restored] = (await client.frames.restore({ ids: [w.second.id], projectId: w.side.id }))
      .items;
    expect(restored).toMatchObject({ status: 'active', projectId: w.side.id });
    expect(restored?.projectDeleted).toBeUndefined();
    expect(there(restored?.files.image.win ?? '')).toBe(true);
    expect((await client.frames.list({ trashed: true })).items).toEqual([]);
  });
});

describe('projects.delete to the trash and projects.undelete', () => {
  it('sends the frames to the trash by default, keeps references and place, and undelete + restore bring it back whole', async () => {
    const { studio, client } = await start();
    const root = join(studioWorld.base, 'gallery', 'fern');
    const w = await world(client, studio.url, root);
    const [first] = (await client.frames.list({ projectId: w.fern.id })).items;
    const before = await client.projects.list();
    const seen = studio.events.bounds()?.newest ?? 0;

    const result = await client.projects.delete({ id: w.fern.id });

    expect(result).toMatchObject({ id: w.fern.id, frames: 0, assets: 0 });
    expect(result.trashed).toEqual([first?.id]);
    expect(there(w.asset.path.win)).toBe(true);
    expect((await client.projects.list()).map((one) => one.slug)).not.toContain('fern');
    const events = studio.events.readAfter(seen);
    expect(events.find((event) => event.type === 'project.deleted')?.data).toEqual(result);
    const trash = await client.frames.list({ workspaceId: w.fern.workspaceId, trashed: true });
    expect(trash.items.map((one) => [one.projectDeleted, one.projectName]).flat()).toEqual([
      true,
      'fern',
      true,
      'fern',
    ]);

    const back = await client.projects.undelete({ id: w.fern.id });

    expect(back).toMatchObject({ id: w.fern.id, slug: 'fern' });
    expect((await client.projects.list()).map((one) => one.slug)).toEqual(
      before.map((one) => one.slug),
    );
    const ids = [first?.id ?? '', w.second.id] as never;
    const restored = (await client.frames.restore({ ids })).items;
    expect(restored.map((one) => one.status)).toEqual(['active', 'active']);
    expect(restored.every((one) => there(one.files.image.win))).toBe(true);
    expect(there(w.asset.path.win)).toBe(true);
    expect(await refusalOf(client.projects.undelete({ id: w.fern.id }))).toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('ends a soft tombstone with its last trashed frame, taking its references with it', async () => {
    const { studio, client } = await start();
    const root = join(studioWorld.base, 'gallery', 'fern');
    const w = await world(client, studio.url, root);
    await client.projects.delete({ id: w.fern.id });
    const trashed = (await client.frames.list({ trashed: true })).items.map((one) => one.id);

    await client.frames.purge({ ids: trashed });

    expect(there(w.asset.path.win)).toBe(false);
    expect(there(join(root, '.onart'))).toBe(false);
    expect(await refusalOf(client.projects.undelete({ id: w.fern.id }))).toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('projects.relocate', () => {
  it('follows a folder the user moved on disk: the root, the frames, the asset and the sidecar, nothing of another project', async () => {
    const { studio, client } = await start();
    const root = join(studioWorld.base, 'gallery', 'fern');
    const moved = join(studioWorld.base, 'elsewhere', 'fern-new');
    const w = await world(client, studio.url, root);
    const otherBefore = await client.frames.get({ id: w.other.id });
    mkdirSync(join(moved, '..'), { recursive: true });
    renameSync(root, moved);
    const seen = studio.events.bounds()?.newest ?? 0;

    const result = await client.projects.relocate({ id: w.fern.id, outputRoot: moved });

    expect(result).toMatchObject({ frames: 1, found: 1, sidecars: 1, failedSidecars: [] });
    expect(result.project.outputRoot.win).toBe(moved);
    expect((await client.projects.list()).find((one) => one.id === w.fern.id)?.outputRoot.win).toBe(
      moved,
    );
    const first = await client.frames.get({ id: w.first.id });
    expect(first.files.image.win).toBe(join(moved, relative(root, w.first.files.image.win)));
    expect(there(first.files.image.win)).toBe(true);
    expect(JSON.parse(readFileSync(first.files.sidecar.win, 'utf8'))).toMatchObject({
      files: { image: { win: first.files.image.win }, sidecar: { win: first.files.sidecar.win } },
    });
    expect(await client.frames.get({ id: w.other.id })).toEqual(otherBefore);
    expect(there(join(moved, '.onart', 'refs'))).toBe(true);
    expect(
      studio.events
        .readAfter(seen)
        .filter((event) => event.type === 'project.updated')
        .map((event) => event.data),
    ).toEqual([result.project]);

    // the same root again only runs the sidecar pass; a folder with none of its frames is refused over the wire
    expect(await client.projects.relocate({ id: w.fern.id, outputRoot: moved })).toMatchObject({
      frames: 1,
      found: 1,
      sidecars: 0,
    });
    const empty = join(studioWorld.base, 'elsewhere', 'empty');
    mkdirSync(empty, { recursive: true });
    expect(await refusalOf(client.projects.relocate({ id: w.fern.id, outputRoot: empty }))).toEqual(
      {
        code: 'INVALID_INPUT',
        message: expect.any(String) as string,
        data: { key: 'outputRoot', reason: 'no-files', frames: 1 },
      },
    );
  });
});

describe('projects.delete beside assets.upload', () => {
  it('settles the race of the upload with the delete: the upload lands before it, or is NOT_FOUND, and no ref or row outlives the project', async () => {
    const { client } = await start();
    const bytes = flatPng(40, 20);
    for (let round = 0; round < 2; round += 1) {
      const root = join(studioWorld.base, 'gallery', `race-${String(round)}`);
      const project = await client.projects.add({
        slug: `race-${String(round)}`,
        outputRoot: root,
      });
      const upload = client.assets.upload({
        projectId: project.id,
        file: new File([new Uint8Array(bytes)], 'coat.png', { type: 'image/png' }),
      });
      const removal = client.projects.delete({ id: project.id, purge: true });
      // a round flips which call starts first, so both orders are met
      const [uploaded, deleted] =
        round % 2 === 0
          ? await Promise.allSettled([upload, removal])
          : (await Promise.allSettled([removal, upload])).reverse();

      expect(deleted?.status).toBe('fulfilled');
      if (uploaded?.status === 'rejected') {
        expect(uploaded.reason).toMatchObject({ code: 'NOT_FOUND' });
      }
      expect((await client.projects.list()).map((one) => one.id)).not.toContain(project.id);
      // nothing of the project is left: no reference file, no root, no row that names it
      expect(there(join(root, '.onart'))).toBe(false);
      expect(there(root)).toBe(false);
      expect(await refusalOf(client.turns.list({ projectId: project.id }))).toMatchObject({
        code: 'NOT_FOUND',
      });
    }
  });
});
