import { MAIN_WORKSPACE_ID, MAX_FRAMES_PER_CALL, pathPairFromWindows } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { purgeAsset, purgeFrame, purgeIdOf } from '../../testing/purge-project-world.ts';
import {
  activeIdsOf,
  ART,
  BANNER,
  BLANK,
  filesOf,
  gather,
  keepProjects,
  OLD_ID,
  POSTER,
  projectOf,
  PURGE,
  refPath,
  slugsOf,
  statusOf,
  statuses,
  times,
  WORK,
  workspaceWorld as world,
} from '../../testing/workspace-delete-world.ts';

import type { Preset, PresetKind, Project, ProjectId } from '@onart/contracts';

/** `workspaces.delete` by each fate over the real frame actions and project removal on fakes. */

describe('workspaces.delete: purge', () => {
  it('deletes the projects, their frames, references and trash for good, and leaves a file the studio did not make', async () => {
    const s = await world([purgeAsset('a', BANNER, refPath(BANNER, 'd'), 'd')]);
    s.files.disk.set('E:\\gallery\\banner\\notes.txt', { text: 'the user put this here' });

    const result = await s.remove({ id: WORK.id, fate: PURGE });

    expect(result).toEqual({ id: WORK.id, fate: 'purge', projects: 3, frames: 4, trashed: 4 });
    expect(statuses(s, 1, 2, 3, 4, 5, 6, 7, 8)).toEqual(times(8, 'purged'));
    expect(statusOf(s, 9)).toBe('active');
    expect(filesOf(s)).toEqual([
      'E:\\gallery\\banner\\notes.txt',
      'E:\\gallery\\mine\\n9.json',
      'E:\\gallery\\mine\\n9.png',
    ]);
    expect(s.projects.list().map((project) => project.slug)).toEqual(['mine']);
    expect(s.projects.listTombstones()).toEqual([]);
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
    expect(s.bus.events.filter((event) => event.type === 'project.deleted')).toHaveLength(3);
    expect(s.bus.events.at(-1)).toMatchObject({
      type: 'workspace.changed',
      data: { id: WORK.id },
    });
  });

  it('purges a frame whose image file is gone in its row alone, so the delete finishes', async () => {
    const s = await world();
    s.files.disk.delete(purgeFrame(1, BANNER).files.image.win);

    await s.remove({ id: WORK.id, fate: PURGE });

    expect(statusOf(s, 1)).toBe('purged');
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
  });
});

describe('workspaces.delete: move, keeping the projects', () => {
  it('moves every project as it is and its trash with it: the files stay and the tombstone follows', async () => {
    const s = await world();
    const before = filesOf(s);

    const result = await s.remove({ id: WORK.id, fate: keepProjects(true) });

    expect(result).toEqual({ id: WORK.id, fate: 'projects', projects: 3, frames: 4, trashed: 4 });
    expect(slugsOf(s, MAIN_WORKSPACE_ID).sort()).toEqual(['banner', 'blank', 'mine', 'poster']);
    expect(s.projects.findTombstone(OLD_ID)?.workspaceId).toBe(MAIN_WORKSPACE_ID);
    expect(statuses(s, 1, 2, 3, 5, 4, 6, 7, 8)).toEqual([
      ...times(4, 'active'),
      ...times(4, 'trashed'),
    ]);
    expect(filesOf(s)).toEqual(before);
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
    expect(s.bus.events.filter((event) => event.type === 'project.updated')).toHaveLength(3);
    expect(s.bus.events.at(-1)).toMatchObject({ type: 'workspace.changed', data: { id: WORK.id } });
  });

  it('keeps the user’s order of the projects in the other workspace', async () => {
    const s = await world();
    s.projects.setPositions([
      { id: POSTER.id, position: 30 },
      { id: BLANK.id, position: 20 },
      { id: BANNER.id, position: 10 },
    ]);

    await s.remove({ id: WORK.id, fate: keepProjects(true) });

    const places = s.projects.positions();
    const place = (id: ProjectId): number => places.get(id) ?? 0;
    expect(place(POSTER.id)).toBeGreaterThan(place(BLANK.id));
    expect(place(BLANK.id)).toBeGreaterThan(place(BANNER.id));
  });

  it('purges the trash instead when it is not kept: the live projects’ and the tombstone’s, which ends', async () => {
    const s = await world();

    const result = await s.remove({ id: WORK.id, fate: keepProjects(false) });

    expect(result).toMatchObject({ fate: 'projects', projects: 3, frames: 4, trashed: 4 });
    expect(statuses(s, 4, 6, 7, 8)).toEqual(times(4, 'purged'));
    expect(statuses(s, 1, 2, 3, 5)).toEqual(times(4, 'active'));
    expect(s.projects.findTombstone(OLD_ID)).toBeUndefined();
    expect(slugsOf(s, MAIN_WORKSPACE_ID).sort()).toEqual(['banner', 'blank', 'mine', 'poster']);
  });

  it('moves rows while jobs run, as moveProject does', async () => {
    const s = await world();
    s.running.add(POSTER.id);
    s.inUse.add(purgeIdOf(5));

    await s.remove({ id: WORK.id, fate: keepProjects(true) });

    expect(slugsOf(s, MAIN_WORKSPACE_ID)).toContain('poster');
  });
});

describe('workspaces.delete: move into one project', () => {
  const assets = () => [
    purgeAsset('a', BANNER, refPath(BANNER, 'd'), 'd'),
    purgeAsset('b', POSTER, refPath(POSTER, 'd'), 'd'),
    purgeAsset('c', POSTER, refPath(POSTER, 'e'), 'e'),
  ];

  it('makes a project named after the workspace and moves every frame and reference into it; the trash follows', async () => {
    const s = await world(assets());

    const result = await s.remove({ id: WORK.id, fate: gather(true) });

    const made = s.projects.list().find((project) => project.name === 'Work');
    expect(made).toMatchObject({
      slug: 'work',
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: { win: 'E:\\gallery\\work' },
    });
    expect(result).toEqual({
      id: WORK.id,
      fate: 'one',
      projects: 3,
      frames: 4,
      trashed: 4,
      project: made?.id,
    });
    expect([1, 2, 3, 5].map((n) => projectOf(s, n))).toEqual(times(4, made?.id ?? ''));
    expect(s.repo.findById(purgeIdOf(2))?.files.image.win).toBe('E:\\gallery\\work\\n2.png');
    expect(filesOf(s)).toEqual(
      expect.arrayContaining([
        'E:\\gallery\\work\\n1.png',
        'E:\\gallery\\work\\n1.json',
        'E:\\gallery\\work\\n5.png',
      ]),
    );
    expect(filesOf(s).some((path) => /\\(banner|poster)\\(t\\)?n[1235]\./.test(path))).toBe(false);
    // the references: the first keeps its id and moves its file, a second with the same content stays behind and goes with
    // its project, a different one follows
    const refs = ['d', 'e'].map(
      (digit) => `E:\\gallery\\work\\.onart\\refs\\${digit.repeat(64)}.png`,
    );
    expect(
      s.assets.listByProject(made?.id ?? 'prj_none').map((row) => [row.id, row.path.win]),
    ).toEqual([
      ['ast_aaaaaaaaaa', refs[0]],
      ['ast_cccccccccc', refs[1]],
    ]);
    expect(filesOf(s).filter((path) => path.includes('.onart'))).toEqual(refs);
    // the old projects are gone; their trashed frames wait in tombstones that moved with them
    expect(slugsOf(s, WORK.id)).toEqual([]);
    expect(s.projects.listTombstones().map((one) => one.project.workspaceId)).toEqual(
      times(3, MAIN_WORKSPACE_ID),
    );
    expect(statuses(s, 4, 6, 7, 8)).toEqual(times(4, 'trashed'));
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
  });

  it('removes the folders the moved frames leave empty and the emptied root, but not a folder that still holds a file', async () => {
    const s = await world(assets(), [], [purgeFrame(20, POSTER, 'main')]);
    // a disk keeps the folder a file lay in; the user's own file keeps its folder and the project's root
    s.files.makeFolder('E:\\gallery\\banner\\t');
    s.files.disk.set('E:\\gallery\\poster\\main\\notes.txt', { text: 'the user’s' });

    await s.remove({ id: WORK.id, fate: gather(true) });

    const there = (path: string) => s.files.exists(path);
    expect(await there('E:\\gallery\\banner\\t')).toBe(false);
    expect(await there('E:\\gallery\\banner')).toBe(false);
    expect(await there('E:\\gallery\\poster\\main\\notes.txt')).toBe(true);
    expect(await there('E:\\gallery\\poster')).toBe(true);
    expect(await there('E:\\gallery\\work\\n20.png')).toBe(true);
  });

  it('makes the gathering project in the place of the workspace it goes into', async () => {
    const s = await world(assets());
    s.workspaces.setStorage(MAIN_WORKSPACE_ID, pathPairFromWindows('E:\\Fern'));

    await s.remove({ id: WORK.id, fate: gather(true) });

    expect(s.projects.list().find((project) => project.name === 'Work')?.outputRoot.win).toBe(
      'E:\\Fern\\work',
    );
  });

  it('keeps the user’s order of a project’s frames across the chunks of the move', async () => {
    const many = Array.from({ length: MAX_FRAMES_PER_CALL + 2 }, (_, index) =>
      purgeFrame(100 + index, BANNER),
    );
    const s = await world([], [], many);
    const before = activeIdsOf(s, BANNER.id);

    const { project } = await s.remove({ id: WORK.id, fate: gather(true) });

    const after = activeIdsOf(s, project ?? 'prj_0000000000');
    expect(after.filter((id) => before.includes(id))).toEqual(before);
  });

  it('finishes when a card’s main takes the last of a tombstone’s trash with the chunk before', async () => {
    const versions = Array.from({ length: MAX_FRAMES_PER_CALL }, (_, index) =>
      purgeFrame(101 + index, ART, '', { cardId: purgeIdOf(100), main: false }),
    );
    const s = await world([], [ART], [purgeFrame(100, ART), ...versions]);
    await s.trashFrames({ ids: [purgeIdOf(100)] });
    s.projects.bury(ART.id, '2026-10-29T00:00:00.000Z');

    await s.remove({ id: WORK.id, fate: gather(false) });

    expect(s.projects.listTombstones()).toEqual([]);
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
  });

  it('makes no project for a workspace that holds only trash: the trash follows', async () => {
    const s = await world();
    for (const id of [BANNER.id, POSTER.id, BLANK.id]) {
      await s.deleteProject({ id });
    }

    const result = await s.remove({ id: WORK.id, fate: gather(true) });

    expect(result.project).toBeUndefined();
    expect(s.projects.list().some((project) => project.name === 'Work')).toBe(false);
    expect(statuses(s, 4, 6, 7, 8)).toEqual(times(4, 'trashed'));
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
  });

  it('carries each project’s saved texts into the new project, once when two hold the same text', async () => {
    const s = await world();
    const text = (id: string, project: Project, kind: PresetKind, words: string): Preset => ({
      id: `pre_${id}`,
      kind,
      name: words,
      text: words,
      projectId: project.id,
      builtin: false,
    });
    s.presets.insert(text('a000000001', BANNER, 'style', 'Soft light'));
    s.presets.insert(text('a000000002', POSTER, 'style', 'soft  LIGHT'));
    s.presets.insert(text('a000000003', POSTER, 'prompt', 'A red door'));

    await s.remove({ id: WORK.id, fate: gather(true) });

    const made = s.projects.list().find((project) => project.name === 'Work');
    expect(s.presets.rows.map((one) => [one.kind, one.projectId, one.text])).toEqual(
      expect.arrayContaining([
        ['style', made?.id, 'Soft light'],
        ['prompt', made?.id, 'A red door'],
      ]),
    );
    expect(s.presets.rows).toHaveLength(2);
  });

  it('moves a frame whose image file is gone in its row alone, its sidecar with it', async () => {
    const s = await world();
    s.files.disk.delete(purgeFrame(1, BANNER).files.image.win);

    await s.remove({ id: WORK.id, fate: gather(true) });

    const moved = s.repo.findById(purgeIdOf(1));
    expect(moved).toMatchObject({ status: 'active' });
    expect(moved?.files.image.win).toBe('E:\\gallery\\work\\n1.png');
    expect(s.files.disk.has(moved?.files.image.win ?? '')).toBe(false);
    expect(s.files.disk.has('E:\\gallery\\work\\n1.json')).toBe(true);
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
  });
});
