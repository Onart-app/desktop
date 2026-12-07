import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { BUILTIN_NEGATIVES, MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqlitePresets, makeSqliteProfiles } from './library-repositories.ts';
import { openStudioDatabase } from './open-database.ts';
import { makeSqliteProjects } from './project-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Clock } from '@onart/core';
import type { ProjectId, SavedProfile } from '@onart/contracts';

const clock: Clock = { now: () => new Date('2026-10-17T12:00:00.000Z') };

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-library-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const profile = (id: string, model: string, name: string): SavedProfile => ({
  id: `prf_${id}`,
  model,
  name,
  values: {
    steps: 25,
    cfg: 1,
    cfgWithNegative: 2.5,
    longSide: 1536,
    count: 2,
    loras: [{ name: 'style\\ink.safetensors', strength: 0.8 }],
  },
  createdAt: '2026-10-17T12:00:00.000Z',
});

describe('makeSqliteProfiles', () => {
  it('stores profiles per model, oldest first, and keeps them across a reopen', () => {
    const profiles = makeSqliteProfiles(database.db);
    const a = profile('0000000001', 'qwen-image-2.1', 'Портрет');
    const b = profile('0000000002', 'stub', 'Портрет');
    const c = profile('0000000003', 'qwen-image-2.1', 'Пейзаж');
    for (const one of [a, b, c]) {
      profiles.insert(one);
    }

    expect(profiles.list()).toEqual([a, b, c]);
    expect(profiles.list('qwen-image-2.1')).toEqual([a, c]);
    expect(profiles.findById(b.id)).toEqual(b);
    expect(profiles.findById('prf_zzzzzzzzzz')).toBeUndefined();

    database.close();
    database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
    expect(makeSqliteProfiles(database.db).list()).toEqual([a, b, c]);
  });

  it('renames and removes, and refuses a repeated id with CONFLICT', () => {
    const profiles = makeSqliteProfiles(database.db);
    const a = profile('0000000001', 'stub', 'One');
    profiles.insert(a);
    expect(() => {
      profiles.insert(a);
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }));

    profiles.rename(a.id, 'Two');
    expect(profiles.findById(a.id)?.name).toBe('Two');
    profiles.remove(a.id);
    expect(profiles.list()).toEqual([]);
  });

  it('replaces only the values of a profile', () => {
    const profiles = makeSqliteProfiles(database.db);
    const a = profile('0000000001', 'stub', 'One');
    profiles.insert(a);
    const values = { steps: 8, cfg: 2, cfgWithNegative: 3 };
    profiles.setValues(a.id, values);
    expect(profiles.findById(a.id)).toEqual({ ...a, values });
  });

  it('drops a values key a newer version wrote, or the creativity of an old one, when reading', () => {
    const profiles = makeSqliteProfiles(database.db);
    database.db
      .prepare(
        'INSERT INTO profiles (id, model, name, values_json, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(
        'prf_0000000001',
        'stub',
        'New',
        JSON.stringify({ steps: 5, cfg: 1, cfgWithNegative: 2, creativity: 30, future: 1 }),
        '2026-10-17T12:00:00.000Z',
      );
    expect(profiles.list()[0]?.values).toEqual({ steps: 5, cfg: 1, cfgWithNegative: 2 });
  });
});

/** The built-in negatives as `negative-presets.md` beside this test lists them: `- Name: text`. */
const mockupNegatives = (): { name: string; text: string }[] =>
  readFileSync(resolve(import.meta.dirname, 'negative-presets.md'), 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('- '))
    .map((line) => {
      const colon = line.indexOf(':');
      return { name: line.slice(2, colon), text: line.slice(colon + 1).trim() };
    });

describe('makeSqlitePresets', () => {
  it('seeds the seven built-in negatives exactly as the mockup note lists them', () => {
    const presets = makeSqlitePresets(database.db, clock);
    const seeded = presets.list('negative');
    expect(seeded).toHaveLength(7);
    expect(seeded.map(({ name, text }) => ({ name, text }))).toEqual(mockupNegatives());
    expect(seeded.every((preset) => preset.builtin && preset.kind === 'negative')).toBe(true);
    expect(seeded.map((preset) => preset.name)).toEqual(
      BUILTIN_NEGATIVES.map((negative) => negative.name),
    );
    expect(presets.list('prompt')).toEqual([]);
  });

  it('appends to the end of its kind and keeps order across a reopen', () => {
    const presets = makeSqlitePresets(database.db, clock);
    presets.insert({
      id: 'pre_0000000001',
      kind: 'prompt',
      name: 'One',
      text: 'one',
      builtin: false,
    });
    presets.insert({
      id: 'pre_0000000002',
      kind: 'negative',
      name: 'Mine',
      text: 'mine',
      builtin: false,
    });
    presets.insert({
      id: 'pre_0000000003',
      kind: 'prompt',
      name: 'Two',
      text: 'two',
      builtin: false,
    });

    expect(presets.list('prompt').map((p) => p.id)).toEqual(['pre_0000000001', 'pre_0000000003']);
    expect(presets.list('negative').at(-1)?.id).toBe('pre_0000000002');
    expect(presets.findById('pre_0000000002')).toEqual({
      id: 'pre_0000000002',
      kind: 'negative',
      name: 'Mine',
      text: 'mine',
      builtin: false,
    });

    database.close();
    database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
    expect(
      makeSqlitePresets(database.db, clock)
        .list('prompt')
        .map((p) => p.name),
    ).toEqual(['One', 'Two']);
  });

  it('reorders one kind only, renames and removes; a removed built-in stays removed', () => {
    const presets = makeSqlitePresets(database.db, clock);
    const ids = presets.list('negative').map((p) => p.id);
    presets.insert({
      id: 'pre_0000000001',
      kind: 'prompt',
      name: 'One',
      text: 'one',
      builtin: false,
    });

    presets.reorder('negative', [...ids].reverse());
    expect(presets.list('negative').map((p) => p.id)).toEqual([...ids].reverse());
    expect(presets.list('prompt').map((p) => p.id)).toEqual(['pre_0000000001']);

    presets.rename('pre_nb00000001', 'Other');
    expect(presets.findById('pre_nb00000001')?.name).toBe('Other');
    presets.setText('pre_nb00000001', 'new text');
    expect(presets.findById('pre_nb00000001')).toMatchObject({
      name: 'Other',
      text: 'new text',
      builtin: true,
    });
    expect(presets.list('negative').map((p) => p.id)).toEqual([...ids].reverse());
    presets.remove('pre_nb00000001');
    expect(presets.findById('pre_nb00000001')).toBeUndefined();

    presets.insert({
      id: 'pre_0000000002',
      kind: 'negative',
      name: 'Mine',
      text: 'mine',
      builtin: false,
    });
    expect(presets.list('negative').at(-1)?.id).toBe('pre_0000000002');
    expect(presets.list('negative')).toHaveLength(7);

    database.close();
    database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
    expect(makeSqlitePresets(database.db, clock).findById('pre_nb00000001')).toBeUndefined();
  });

  it('inserts at an index in one step, past the end is the end, a failed insert changes no order', () => {
    const presets = makeSqlitePresets(database.db, clock);
    const mine = (n: number) => ({
      id: `pre_000000000${String(n)}` as const,
      kind: 'prompt' as const,
      name: `P${String(n)}`,
      text: `t${String(n)}`,
      builtin: false,
    });
    presets.insert(mine(1));
    presets.insert(mine(2));
    presets.insert(mine(3), 1);
    expect(presets.list('prompt').map((p) => p.name)).toEqual(['P1', 'P3', 'P2']);
    presets.insert(mine(4), 0);
    presets.insert(mine(5), 99);
    expect(presets.list('prompt').map((p) => p.name)).toEqual(['P4', 'P1', 'P3', 'P2', 'P5']);
    const negatives = presets.list('negative').map((p) => p.id);
    presets.insert({ ...mine(6), kind: 'negative' }, 2);
    expect(presets.list('negative').map((p) => p.id)).toEqual([
      ...negatives.slice(0, 2),
      'pre_0000000006',
      ...negatives.slice(2),
    ]);

    const before = presets.list('prompt');
    expect(() => {
      presets.insert(mine(1), 0);
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }));
    expect(presets.list('prompt')).toEqual(before);
    // the failed write rolled back: a following one still works
    presets.insert(mine(7));
    expect(presets.list('prompt').at(-1)?.name).toBe('P7');
  });

  describe('by project (migration 025)', () => {
    const A: ProjectId = 'prj_aaaaaaaaaa';
    const B: ProjectId = 'prj_bbbbbbbbbb';
    const style = (n: number, projectId?: ProjectId) => ({
      id: `pre_000000000${String(n)}` as const,
      kind: 'style' as const,
      name: `S${String(n)}`,
      text: `style ${String(n)}`,
      builtin: false,
      ...(projectId === undefined ? {} : { projectId }),
    });
    const addProjects = (): void => {
      for (const [id, slug] of [
        [A, 'a'],
        [B, 'b'],
      ] as const) {
        makeSqliteProjects(database.db).insert({
          id,
          slug,
          name: slug,
          workspaceId: MAIN_WORKSPACE_ID,
          outputRoot: pathPairFromWindows(`E:\\${slug}`),
          createdAt: '2026-10-17T12:00:00.000Z',
        });
      }
    };

    it('lists the project’s own first, then the global ones, and counts an index in the row’s own place', () => {
      addProjects();
      const presets = makeSqlitePresets(database.db, clock);
      presets.insert(style(1));
      presets.insert(style(2, A));
      presets.insert(style(3, B));
      presets.insert(style(4, A));
      presets.insert(style(5, A), 0);
      presets.insert(style(6), 0);

      const names = (projectId?: ProjectId) =>
        presets.list('style', projectId).map((preset) => preset.name);
      expect(names(A)).toEqual(['S5', 'S2', 'S4', 'S6', 'S1']);
      expect(names(B)).toEqual(['S3', 'S6', 'S1']);
      expect(names()).toEqual(['S6', 'S1']);
      expect(presets.list('prompt', A)).toEqual([]);
      expect(presets.findById('pre_0000000002')).toMatchObject({ projectId: A });
      expect(presets.findById('pre_0000000001')).not.toHaveProperty('projectId');
    });

    it('reorders the list a project sees and leaves the other projects’ alone', () => {
      addProjects();
      const presets = makeSqlitePresets(database.db, clock);
      presets.insert(style(1));
      presets.insert(style(2, A));
      presets.insert(style(3, A));
      presets.insert(style(4, B));

      presets.reorder('style', ['pre_0000000001', 'pre_0000000003', 'pre_0000000002']);

      expect(presets.list('style', A).map((preset) => preset.name)).toEqual(['S3', 'S2', 'S1']);
      expect(presets.list('style', B).map((preset) => preset.name)).toEqual(['S4', 'S1']);
    });

    it('moves a project’s texts after the target’s own, dropping one the target holds in another spelling', () => {
      addProjects();
      const presets = makeSqlitePresets(database.db, clock);
      presets.insert(style(1, B));
      presets.insert({ ...style(2, A), text: 'STYLE  1' });
      presets.insert(style(3, A));
      presets.insert({ ...style(4, A), kind: 'prompt' });
      presets.insert(style(5));

      presets.moveToProject(A, B);

      expect(presets.list('style', B).map((preset) => preset.name)).toEqual(['S1', 'S3', 'S5']);
      expect(presets.list('prompt', B).map((preset) => preset.name)).toEqual(['S4']);
      expect(presets.findById('pre_0000000002')).toBeUndefined();
      expect(presets.list('style', A).map((preset) => preset.name)).toEqual(['S5']);
      expect(presets.findById('pre_0000000003')).toMatchObject({ projectId: B });
    });

    it('refuses a project the studio does not hold (core checks first), and a project’s removal or burial takes its presets along', () => {
      addProjects();
      const presets = makeSqlitePresets(database.db, clock);
      expect(() => {
        presets.insert(style(1, 'prj_zzzzzzzzzz'));
      }).toThrow(expect.objectContaining({ code: 'INTERNAL' }));

      presets.insert(style(2, A));
      presets.insert(style(3, B));
      const projects = makeSqliteProjects(database.db);
      projects.remove(A);

      expect(presets.findById('pre_0000000002')).toBeUndefined();
      expect(presets.findById('pre_0000000003')).toBeDefined();

      projects.bury(B, '2026-10-29T00:00:00.000Z');
      expect(presets.findById('pre_0000000003')).toBeUndefined();
    });
  });

  it('refuses a repeated id with CONFLICT', () => {
    const presets = makeSqlitePresets(database.db, clock);
    expect(() => {
      presets.insert({
        id: 'pre_nb00000001',
        kind: 'prompt',
        name: 'x',
        text: 'x',
        builtin: false,
      });
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }));
  });
});
