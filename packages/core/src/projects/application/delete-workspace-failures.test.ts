import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { purgeAsset, purgeFrame, purgeIdOf } from '../../testing/purge-project-world.ts';
import {
  ART,
  BANNER,
  BLANK,
  failure,
  gather,
  keepProjects,
  OLD_ID,
  POSTER,
  projectOf,
  PURGE,
  refPath,
  refusalOf,
  SESSION_SPACE,
  statusOf,
  statuses,
  times,
  WORK,
  workspaceWorld as world,
} from '../../testing/workspace-delete-world.ts';

import type { ProjectId, Workspace } from '@onart/contracts';

/** `workspaces.delete`'s refusals and failures midway, `workspaces.contents`, and the move of the references. */

describe('workspaces.delete: refusals', () => {
  it('refuses the session, the last normal workspace and an unknown one', async () => {
    const s = await world();

    expect(await refusalOf(s.remove({ id: SESSION_SPACE.id, fate: PURGE }))).toMatchObject({
      reason: 'anonymous',
    });
    expect(await refusalOf(s.remove({ id: 'wsp_cccccccccc', fate: PURGE }))).toMatchObject({
      code: 'NOT_FOUND',
    });
    s.workspaces.remove(WORK.id);
    expect(await refusalOf(s.remove({ id: MAIN_WORKSPACE_ID, fate: PURGE }))).toMatchObject({
      reason: 'last',
    });
  });

  it('refuses a purge and a delete into one project while a job of a project waits or runs, before anything changes', async () => {
    const s = await world();
    s.running.add(POSTER.id);

    for (const fate of [PURGE, gather(true)]) {
      expect(await refusalOf(s.remove({ id: WORK.id, fate }))).toEqual({
        code: 'CONFLICT',
        reason: 'busy',
        projects: ['poster'],
      });
    }
    expect(statuses(s, 1, 2, 3, 4, 5, 6)).toEqual([
      ...times(3, 'active'),
      'trashed',
      'active',
      'trashed',
    ]);
    expect(s.projects.list()).toHaveLength(4);
    expect(s.workspaces.findById(WORK.id)).toBeDefined();
  });

  it('refuses a delete into one project while a job reads a frame that would move, and makes no project', async () => {
    const s = await world();
    s.inUse.add(purgeIdOf(5));

    expect(await refusalOf(s.remove({ id: WORK.id, fate: gather(true) }))).toEqual({
      code: 'CONFLICT',
      reason: 'busy',
      projects: ['poster'],
    });
    expect(s.projects.list()).toHaveLength(4);
  });

  it('refuses a delete that purges the trash while a job reads a trashed frame, a tombstone’s too, before anything changes', async () => {
    const s = await world();
    s.inUse.add(purgeIdOf(7)); // the tombstone `old` holds it

    for (const fate of [PURGE, gather(false), keepProjects(false)]) {
      expect(await refusalOf(s.remove({ id: WORK.id, fate }))).toMatchObject({
        code: 'CONFLICT',
        reason: 'in-use',
      });
    }
    expect(statuses(s, 1, 4, 7)).toEqual(['active', 'trashed', 'trashed']);
    expect(s.projects.list()).toHaveLength(4);
    expect(s.workspaces.findById(WORK.id)).toBeDefined();

    // the trash that is kept is not purged, so the frame stays where it is
    await s.remove({ id: WORK.id, fate: keepProjects(true) });
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
    expect(statusOf(s, 7)).toBe('trashed');
  });

  it('refuses a delete into one project while a project’s folder is gone though its rows name files, and leaves nothing behind', async () => {
    const s = await world([purgeAsset('a', BANNER, refPath(BANNER, 'd'), 'd')]);
    // the user’s disk is unplugged: nothing of `banner` and `poster` is there any more
    for (const path of [...s.files.disk.keys()]) {
      if (/^E:\\gallery\\(?:banner|poster)\\/.test(path)) {
        s.files.disk.delete(path);
      }
    }
    const before = [...s.files.disk.keys()].sort();

    expect(await refusalOf(s.remove({ id: WORK.id, fate: gather(true) }))).toEqual({
      code: 'CONFLICT',
      reason: 'root-missing',
      projects: ['banner', 'poster'],
    });

    expect(s.projects.list().some((project) => project.name === 'Work')).toBe(false);
    expect(s.projects.list()).toHaveLength(4);
    expect([...s.files.disk.keys()].sort()).toEqual(before);
    expect(statuses(s, 1, 2, 3, 5)).toEqual(times(4, 'active'));
    expect(s.assets.listByProject(BANNER.id)).toHaveLength(1);
    expect(s.workspaces.findById(WORK.id)).toBeDefined();
    // a purge and the move of rows are not refused: a purge is row-only for a gone root, and rows move while files stay
    await s.remove({ id: WORK.id, fate: keepProjects(true) });
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
  });

  it('refuses a move into the workspace itself, the session or an unknown one, and a project that is not one of the target', async () => {
    const s = await world();
    const move = (into: Workspace['id'], project?: ProjectId) =>
      s.remove({
        id: WORK.id,
        fate: { kind: 'move', into, keep: 'one', trash: true, ...(project && { project }) },
      });

    expect(await refusalOf(move(WORK.id))).toMatchObject({ code: 'INVALID_INPUT' });
    expect(await refusalOf(move(SESSION_SPACE.id))).toMatchObject({ code: 'NOT_FOUND' });
    expect(await refusalOf(move('wsp_cccccccccc'))).toMatchObject({ code: 'NOT_FOUND' });
    expect(await refusalOf(move(MAIN_WORKSPACE_ID, BANNER.id))).toMatchObject({
      code: 'INVALID_INPUT',
      reason: 'not-in-target',
    });
    expect(await refusalOf(move(MAIN_WORKSPACE_ID, 'prj_9999999999'))).toMatchObject({
      code: 'INVALID_INPUT',
      reason: 'not-in-target',
    });
    expect(s.projects.list()).toHaveLength(4);
  });

  it('without a fate deletes an empty workspace only', async () => {
    const s = await world();

    expect(await refusalOf(s.remove({ id: WORK.id }))).toEqual({
      code: 'CONFLICT',
      reason: 'not-empty',
      projects: ['banner', 'poster', 'blank'],
    });
    for (const id of [BANNER.id, POSTER.id, BLANK.id, OLD_ID]) {
      s.projects.remove(id);
    }

    expect(await s.remove({ id: WORK.id })).toEqual({
      id: WORK.id,
      fate: 'empty',
      projects: 0,
      frames: 0,
      trashed: 0,
    });
  });
});

describe('workspaces.delete: a workspace of empty projects', () => {
  it('goes without a fate when every project it holds holds nothing, and the empty projects go with it', async () => {
    const s = await world();
    for (const id of [POSTER.id, BANNER.id, OLD_ID]) {
      s.projects.remove(id);
    }

    expect(await s.remove({ id: WORK.id })).toEqual({
      id: WORK.id,
      fate: 'empty',
      projects: 0,
      frames: 0,
      trashed: 0,
    });
    expect(s.projects.list().map((project) => project.slug)).not.toContain('blank');
  });

  it('is refused without a fate while it holds «добірки» or board notes, before its empty projects go', async () => {
    const s = await world();
    for (const id of [POSTER.id, BANNER.id, OLD_ID]) {
      s.projects.remove(id);
    }
    s.held.selections[WORK.id] = 1;
    s.held.notes[WORK.id] = [{}, { projectId: BLANK.id }];

    expect(await failure(s.remove({ id: WORK.id }))).toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'not-empty', projects: [], selections: 1, notes: 2 },
    });
    expect(s.workspaces.findById(WORK.id)).toBeDefined();
    expect(s.projects.list().map((project) => project.slug)).toContain('blank');

    s.held.selections[WORK.id] = 0;
    s.held.notes[WORK.id] = [];
    expect(await s.remove({ id: WORK.id })).toMatchObject({ fate: 'empty' });
  });
});

describe('workspaces.delete: a failure midway', () => {
  it('leaves purged frames purged and the rest in place, and a second call finishes', async () => {
    const s = await world();
    let failures = 1;
    s.hooks.beforeDelete = (id) => {
      if (id === POSTER.id && failures > 0) {
        failures -= 1;
        return Promise.reject(new Error('a disk went away'));
      }
      return Promise.resolve();
    };

    await expect(s.remove({ id: WORK.id, fate: PURGE })).rejects.toThrow('a disk went away');

    expect(statuses(s, 1, 2, 3)).toEqual(times(3, 'purged'));
    expect(statuses(s, 5, 6)).toEqual(['active', 'trashed']);
    expect(s.projects.findById(POSTER.id)).toBeDefined();
    expect(s.workspaces.findById(WORK.id)).toBeDefined();

    const result = await s.remove({ id: WORK.id, fate: PURGE });

    expect(result).toMatchObject({ fate: 'purge', projects: 2, frames: 1, trashed: 4 });
    expect(statuses(s, 1, 2, 3, 4, 5, 6, 7, 8)).toEqual(times(8, 'purged'));
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
  });

  it('into one project: the error carries the project, and a second call fills the same one', async () => {
    const s = await world();
    let failures = 1;
    s.hooks.beforeEmptiedDelete = (id) => {
      if (id === POSTER.id && failures > 0) {
        failures -= 1;
        return Promise.reject(new Error('a disk went away'));
      }
      return Promise.resolve();
    };

    const first = await failure(s.remove({ id: WORK.id, fate: gather(true) }));

    const made = s.projects.list().filter((project) => project.name === 'Work');
    expect(made).toHaveLength(1);
    expect(first).toMatchObject({ code: 'INTERNAL', details: { project: made[0]?.id } });
    expect([1, 2, 3, 5].map((n) => projectOf(s, n))).toEqual(times(4, made[0]?.id ?? ''));
    expect(s.projects.findById(POSTER.id)).toBeDefined();
    expect(s.workspaces.findById(WORK.id)).toBeDefined();

    const result = await s.remove({ id: WORK.id, fate: gather(true, made[0]?.id) });

    expect(result).toMatchObject({ fate: 'one', projects: 2, frames: 0, project: made[0]?.id });
    expect(s.projects.list().filter((project) => project.name === 'Work')).toHaveLength(1);
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
  });

  it('into one project: a root that goes out of reach midway is no missing file, so no row moves and a second call moves the files', async () => {
    const s = await world();
    const unplugged = [...s.files.disk].filter(([path]) =>
      path.startsWith(`${POSTER.outputRoot.win}\\`),
    );
    // the disk of `poster` is pulled once `banner` has been emptied: the check before the first write passed
    s.hooks.beforeEmptiedDelete = () => {
      for (const [path] of unplugged) {
        s.files.disk.delete(path);
      }
      return Promise.resolve();
    };

    const first = await failure(s.remove({ id: WORK.id, fate: gather(true) }));

    const made = s.projects.list().find((project) => project.name === 'Work');
    expect(first).toMatchObject({ code: 'NOT_FOUND', details: { project: made?.id } });
    expect(projectOf(s, 1)).toBe(made?.id);
    expect(s.repo.findById(purgeIdOf(5))?.files).toEqual(purgeFrame(5, POSTER).files);
    expect(s.projects.findById(POSTER.id)).toBeDefined();
    expect(s.workspaces.findById(WORK.id)).toBeDefined();

    s.hooks.beforeEmptiedDelete = () => Promise.resolve();
    for (const [path, file] of unplugged) {
      s.files.disk.set(path, file);
    }
    await s.remove({ id: WORK.id, fate: gather(true, made?.id) });

    expect(s.files.disk.has('E:\\gallery\\work\\n5.png')).toBe(true);
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
  });

  it('never purges a trashed frame restored in place meanwhile: the purge refuses and a second call leaves it active', async () => {
    const s = await world();
    s.hooks.beforePurge = async (ids) => {
      s.hooks.beforePurge = () => Promise.resolve();
      if (ids.includes(purgeIdOf(4))) {
        await s.restoreFrames({ ids: [purgeIdOf(4)] });
      }
    };

    expect(await refusalOf(s.remove({ id: WORK.id, fate: keepProjects(false) }))).toMatchObject({
      code: 'INVALID_INPUT',
    });

    expect(statusOf(s, 4)).toBe('active');
    expect(s.files.disk.has(purgeFrame(4, BANNER).files.image.win)).toBe(true);
    expect(s.workspaces.findById(WORK.id)).toBeDefined();

    await s.remove({ id: WORK.id, fate: keepProjects(false) });

    expect(statuses(s, 4, 6, 7, 8)).toEqual(['active', 'purged', 'purged', 'purged']);
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
  });

  it('never purges an active frame that came back to an emptied project: the delete refuses busy and the project stays', async () => {
    const s = await world();
    s.hooks.beforeEmptiedDelete = async (id) => {
      s.hooks.beforeEmptiedDelete = () => Promise.resolve();
      if (id === BANNER.id) {
        await s.restoreFrames({ ids: [purgeIdOf(4)] });
      }
    };

    const first = await failure(s.remove({ id: WORK.id, fate: gather(true) }));

    const made = s.projects.list().find((project) => project.name === 'Work');
    expect(first).toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'busy', project: made?.id },
    });
    expect(statusOf(s, 4)).toBe('active');
    expect(s.files.disk.has(purgeFrame(4, BANNER).files.image.win)).toBe(true);
    expect(s.projects.findById(BANNER.id)).toBeDefined();

    await s.remove({ id: WORK.id, fate: gather(true, made?.id) });

    expect(projectOf(s, 4)).toBe(made?.id);
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
  });
});

describe('workspaces.delete: what changes meanwhile', () => {
  it('leaves a project the user moved elsewhere during a purge', async () => {
    const s = await world();
    s.hooks.beforeDelete = async (id) => {
      if (id === BANNER.id) {
        await s.moveProject({ projectId: POSTER.id, workspaceId: MAIN_WORKSPACE_ID });
      }
    };

    await s.remove({ id: WORK.id, fate: PURGE });

    expect(s.projects.findById(POSTER.id)?.workspaceId).toBe(MAIN_WORKSPACE_ID);
    expect(statuses(s, 5, 6)).toEqual(['active', 'trashed']);
    expect(s.workspaces.findById(WORK.id)).toBeUndefined();
  });

  it('runs a second call after the first: a double submit makes no second project', async () => {
    const s = await world();

    const [first, second] = await Promise.allSettled([
      s.remove({ id: WORK.id, fate: gather(true) }),
      s.remove({ id: WORK.id, fate: gather(true) }),
    ]);

    expect(first.status).toBe('fulfilled');
    expect(second).toMatchObject({ status: 'rejected', reason: { code: 'NOT_FOUND' } });
    expect(s.projects.list().filter((one) => one.name.startsWith('Work'))).toHaveLength(1);
  });
});

describe('workspaces.contents', () => {
  it('counts the projects, the frames, the trash of projects and tombstones, the references and the roots outside the gallery', async () => {
    const s = await world([purgeAsset('a', BANNER, refPath(BANNER, 'd'), 'd')], [ART]);
    s.repo.insert(purgeFrame(10, ART));

    expect(await s.contents({ id: WORK.id })).toEqual({
      projects: 4,
      frames: 5,
      trashed: 4,
      refs: 1,
      texts: 0,
      selections: 0,
      notes: 0,
      projectNotes: 0,
      trashNotes: 0,
      outside: [{ name: 'art', outputRoot: ART.outputRoot }],
    });
    expect(await s.contents({ id: MAIN_WORKSPACE_ID })).toMatchObject({ projects: 1, frames: 1 });
  });

  it('counts the saved texts, the «добірки» and the board notes a delete would take', async () => {
    const s = await world();
    s.presets.insert({
      id: 'pre_a000000001',
      kind: 'prompt',
      name: 'a fox',
      text: 'a fox',
      projectId: BANNER.id,
      builtin: false,
    });
    s.held.selections[WORK.id] = 2;
    s.held.notes[WORK.id] = [{}, { projectId: BANNER.id }, { projectId: OLD_ID }];

    expect(await s.contents({ id: WORK.id })).toMatchObject({
      texts: 1,
      selections: 2,
      notes: 3,
      projectNotes: 1,
      trashNotes: 1,
    });
    expect(await s.contents({ id: MAIN_WORKSPACE_ID })).toMatchObject({
      texts: 0,
      selections: 0,
      notes: 0,
    });
  });

  it('counts the references a project in the trash still owes, which the purge removes', async () => {
    const s = await world([purgeAsset('a', BLANK, refPath(BLANK, 'd'), 'd')]);
    s.projects.softBury(BLANK.id, '2026-10-30T00:00:00.000Z');

    expect(await s.contents({ id: WORK.id })).toMatchObject({ projects: 2, refs: 1 });
  });

  it('does not find the anonymous session’s workspace, nor an unknown one', async () => {
    const s = await world();

    expect(await refusalOf(s.contents({ id: SESSION_SPACE.id }))).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await refusalOf(s.contents({ id: 'wsp_cccccccccc' }))).toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
