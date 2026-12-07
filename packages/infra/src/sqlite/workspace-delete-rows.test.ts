/**
 * What a workspace delete needs from SQLite: `ProjectRepository.moveTombstones` carrying a workspace's
 * deleted projects (and their trashed frames) to another workspace, and `AssetRepository.reparent` giving a reference to the
 * project that gathers the frames.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteAssets } from './asset-repository.ts';
import { openStudioDatabase } from './open-database.ts';
import { makeSqliteProjects } from './project-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Asset, ProjectId } from '@onart/contracts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-16T12:00:00.000Z') };
const AT = '2026-10-16T12:00:00.000Z';
const WORK = 'wsp_bbbbbbbbbb';
const A = 'prj_aaaaaaaaaa';
const B = 'prj_bbbbbbbbbb';

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-workspace-delete-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  database.db.exec(
    `INSERT INTO workspaces (id, name, kind, position, created_at) VALUES ('${WORK}', 'Робота', 'normal', 1, '2026-10-01T00:00:00.000Z')`,
  );
  const projects = makeSqliteProjects(database.db);
  for (const [id, slug, root] of [
    [A, 'fern', 'E:\\out'],
    [B, 'next', 'E:\\next'],
  ] as const) {
    projects.insert({
      id,
      slug,
      name: slug,
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: pathPairFromWindows(root),
      createdAt: AT,
    });
  }
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const HASH = (digit: string): string => digit.repeat(64);

describe('ProjectRepository.moveTombstones', () => {
  it('moves the tombstones of a workspace to another in one statement and never a live project', () => {
    const projects = makeSqliteProjects(database.db);
    projects.bury(A, AT);

    expect(projects.moveTombstones(MAIN_WORKSPACE_ID, WORK)).toBe(1);

    expect(projects.findTombstone(A)?.workspaceId).toBe(WORK);
    expect(projects.list().map((one) => [one.id, one.workspaceId])).toEqual([
      [B, MAIN_WORKSPACE_ID],
    ]);
    expect(projects.moveTombstones(MAIN_WORKSPACE_ID, WORK)).toBe(0);
  });
});

describe('AssetRepository.reparent', () => {
  const asset = (id: string, projectId: ProjectId, digit: string, path: string): Asset => ({
    id: `ast_${id.repeat(10)}`,
    projectId,
    sha256: HASH(digit),
    name: 'coat.png',
    format: 'png',
    width: 100,
    height: 50,
    path: pathPairFromWindows(path),
    createdAt: AT,
  });

  it('gives an asset to another project under its id and a new path, and refuses a hash the target already holds', () => {
    const assets = makeSqliteAssets(database.db);
    const mine = asset('a', A, 'd', `E:\\out\\_refs\\${HASH('d')}.png`);
    const clash = asset('b', A, 'e', `E:\\out\\_refs\\${HASH('e')}.png`);
    assets.insert(mine);
    assets.insert(clash);
    assets.insert(asset('c', B, 'e', `E:\\next\\_refs\\${HASH('e')}.png`));

    assets.reparent(mine.id, B, `E:\\next\\_refs\\${HASH('d')}.png`);

    expect(assets.findById(mine.id)).toEqual({
      ...mine,
      projectId: B,
      path: pathPairFromWindows(`E:\\next\\_refs\\${HASH('d')}.png`),
    });
    expect(assets.listByProject(A).map((one) => one.id)).toEqual([clash.id]);
    expect(() => {
      assets.reparent(clash.id, B, 'E:\\next\\_refs\\x.png');
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }));
    expect(() => {
      assets.reparent('ast_zzzzzzzzzz', B, 'E:\\next\\_refs\\x.png');
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });

  it('keeps the recorded move of its file until the statement that writes the new place ends it', () => {
    const assets = makeSqliteAssets(database.db);
    const mine = asset('a', A, 'd', `E:\\out\\_refs\\${HASH('d')}.png`);
    assets.insert(mine);
    const move = { from: mine.path.win, to: `E:\\next\\_refs\\${HASH('d')}.png` };

    assets.markMove(mine.id, move);

    expect(assets.pendingMove(mine.id)).toEqual(move);
    expect(assets.listMoves()).toEqual([{ asset: mine, move }]);
    assets.reparent(mine.id, B, move.to, move);
    expect(assets.pendingMove(mine.id)).toEqual(move);
    assets.reparent(mine.id, B, move.to);
    expect(assets.pendingMove(mine.id)).toBeUndefined();
    expect(assets.listMoves()).toEqual([]);
    expect(() => {
      assets.markMove('ast_zzzzzzzzzz', move);
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });
});
