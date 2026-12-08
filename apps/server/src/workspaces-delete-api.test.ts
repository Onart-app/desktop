/**
 * `workspaces.contents | delete` over real files: a studio on port 0 with its own data dir, real frames
 * from the stub engine and an imported ref. A purge deletes what the studio made and leaves a file it did not make; a move
 * that keeps the projects moves no file; a move into one project moves the PNGs and the ref into the new project's folder.
 * The rules behind (the refusals, the failure midway, a frame that comes back meanwhile, a missing image) are core's tests;
 * that `workspaces.delete` is PC-only is `phone-guard-api.test.ts`'s.
 */
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { OWNED_FOLDER_FILE } from '@onart/infra';
import { flatPng } from '@onart/infra/testing';
import { describe, expect, it } from 'vitest';

import { generate, useProjectsWorld } from './testing/projects-world.ts';

const world = useProjectsWorld();
const there = (path: string): boolean => existsSync(path);

/** «Робота» (it starts with its empty «Колекція») with `fern` outside the gallery (frames 1 and 2, the second trashed, a ref and a file of the user's), `inside` and an empty `blank`. */
const workspace = async () => {
  const { client } = await world.start();
  const gallery = join(world.dataDir, 'projects');
  const work = await client.workspaces.add({ name: 'Робота' });
  const fernRoot = join(world.base, 'elsewhere', 'fern');
  const fern = await client.projects.add({
    slug: 'fern',
    outputRoot: fernRoot,
    workspaceId: work.id,
  });
  const inside = await client.projects.add({
    slug: 'inside',
    outputRoot: join(gallery, 'inside'),
    workspaceId: work.id,
  });
  const blank = await client.projects.add({
    slug: 'blank',
    outputRoot: join(gallery, 'blank'),
    workspaceId: work.id,
  });
  const [first, second] = await generate(client, fern, [1, 2]);
  const [third] = await generate(client, inside, [3]);
  if (first === undefined || second === undefined || third === undefined) {
    throw new Error('the stub made no frames');
  }
  await client.frames.trash({ ids: [second.id] });
  const refFile = join(world.base, 'coat.png');
  writeFileSync(refFile, flatPng(40, 20));
  const asset = await client.assets.import({ projectId: fern.id, path: refFile });
  const notes = join(fernRoot, 'notes.txt');
  writeFileSync(notes, 'the user put this here');
  return { client, gallery, work, fern, inside, blank, first, second, third, asset, notes };
};

describe('workspaces.delete over real files', () => {
  it('purges: deletes the pictures, the ref, the trash and the empty folders, and leaves the file the user put there', async () => {
    const w = await workspace();
    const { client, gallery, work } = w;

    const result = await client.workspaces.delete({ id: work.id, fate: { kind: 'purge' } });

    expect(result).toEqual({ id: work.id, fate: 'purge', projects: 4, frames: 2, trashed: 1 });
    expect((await client.workspaces.list()).map((one) => one.id)).toEqual([MAIN_WORKSPACE_ID]);
    expect((await client.projects.list()).map((one) => one.slug)).toEqual(['sandbox']);
    for (const frame of [w.first, w.second, w.third]) {
      expect(there(frame.files.image.win)).toBe(false);
      expect(there(frame.files.sidecar.win)).toBe(false);
    }
    expect(readdirSync(join(gallery, '_trash')).filter((name) => name.endsWith('.png'))).toEqual(
      [],
    );
    expect(there(w.asset.path.win)).toBe(false);
    // his note stays, and so does the mark of the folder Onart made
    expect(readdirSync(w.fern.outputRoot.win).sort()).toEqual([OWNED_FOLDER_FILE, 'notes.txt']);
    expect(there(w.notes)).toBe(true);
    expect(there(w.inside.outputRoot.win)).toBe(false);
    expect(there(w.blank.outputRoot.win)).toBe(false);
    expect((await client.frames.list({ trashed: true })).items).toEqual([]);
  });

  it('keeps the projects: the rows move into the other workspace and no file moves', async () => {
    const { client, work, first, third, asset, notes } = await workspace();

    const result = await client.workspaces.delete({
      id: work.id,
      fate: { kind: 'move', into: MAIN_WORKSPACE_ID, keep: 'projects', trash: true },
    });

    expect(result).toEqual({ id: work.id, fate: 'projects', projects: 4, frames: 2, trashed: 1 });
    const projects = await client.projects.list();
    expect(projects.filter((one) => one.slug !== 'sandbox').map((one) => one.workspaceId)).toEqual([
      MAIN_WORKSPACE_ID,
      MAIN_WORKSPACE_ID,
      MAIN_WORKSPACE_ID,
      MAIN_WORKSPACE_ID,
    ]);
    const trashed = (await client.frames.list({ workspaceId: MAIN_WORKSPACE_ID, trashed: true }))
      .items;
    expect(trashed).toHaveLength(1);
    for (const path of [
      first.files.image.win,
      third.files.image.win,
      trashed[0]?.files.image.win ?? '',
      asset.path.win,
      notes,
    ]) {
      expect(there(path)).toBe(true);
    }
  });

  it('gathers every frame into one project named after the workspace: the pictures and the ref move into its folder, the trash follows', async () => {
    const { client, gallery, work, fern, first, second, third, asset, notes } = await workspace();

    const result = await client.workspaces.delete({
      id: work.id,
      fate: { kind: 'move', into: MAIN_WORKSPACE_ID, keep: 'one', trash: true },
    });

    const made = (await client.projects.list()).find((one) => one.name === 'Робота');
    expect(made).toMatchObject({ slug: 'robota', workspaceId: MAIN_WORKSPACE_ID });
    expect(made?.outputRoot.win).toBe(join(gallery, 'osnovnyi', 'robota'));
    expect(result).toEqual({
      id: work.id,
      fate: 'one',
      projects: 4,
      frames: 2,
      trashed: 1,
      project: made?.id,
    });
    const gathered = (await client.frames.list({ projectId: made?.id })).items;
    expect(gathered.map((one) => one.id).sort()).toEqual([first.id, third.id].sort());
    for (const frame of gathered) {
      expect(frame.files.image.win.startsWith(join(gallery, 'osnovnyi', 'robota'))).toBe(true);
      expect(there(frame.files.image.win)).toBe(true);
      expect(there(frame.files.sidecar.win)).toBe(true);
    }
    expect(there(first.files.image.win)).toBe(false);
    expect(there(third.files.image.win)).toBe(false);
    // the ref went with the frames; the user's file stayed where it was
    expect(there(asset.path.win)).toBe(false);
    expect(
      there(
        join(
          gallery,
          'osnovnyi',
          'robota',
          '.onart',
          'refs',
          asset.path.win.split('\\').at(-1) ?? '',
        ),
      ),
    ).toBe(true);
    expect(readdirSync(fern.outputRoot.win).sort()).toEqual([OWNED_FOLDER_FILE, 'notes.txt']);
    expect(there(notes)).toBe(true);
    // the trashed frame waits in the other workspace's trash, restorable into any project there
    const trashed = (await client.frames.list({ workspaceId: MAIN_WORKSPACE_ID, trashed: true }))
      .items;
    expect(trashed.map((one) => one.id)).toEqual([second.id]);
    expect(there(trashed[0]?.files.image.win ?? '')).toBe(true);
    expect((await client.workspaces.list()).map((one) => one.id)).toEqual([MAIN_WORKSPACE_ID]);
  });

  it('gathers a frame whose picture the user deleted in its row alone, so the delete finishes', async () => {
    const { client, work, third } = await workspace();
    rmSync(third.files.image.win);

    const result = await client.workspaces.delete({
      id: work.id,
      fate: { kind: 'move', into: MAIN_WORKSPACE_ID, keep: 'one', trash: true },
    });

    const frames = (await client.frames.list({ projectId: result.project })).items;
    expect(frames.map((one) => one.id)).toContain(third.id);
  });
});
