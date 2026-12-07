/** Collections over SQLite: the lists, the view, and where a membership ends. */
import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeSqliteCollections } from './collection-repository.ts';
import { makeSqliteFrames } from './frame-repository.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteWorkspaces } from './workspace-repository.ts';
import { AT, database, insertFrame, useFeedDatabase } from './turn-feed-fixture.ts';

import type { Collection, CollectionId, FrameId } from '@onart/contracts';

useFeedDatabase();

const WORK = 'wsp_bbbbbbbbbb';
const idOf = (n: number): FrameId => `frm_${String(n).padStart(10, '0')}`;
const colId = (letter: string): CollectionId => `col_${letter.repeat(10)}`;

const collections = () => makeSqliteCollections(database.db);
const frames = () => makeSqliteFrames(database.db);

const add = (
  id: CollectionId,
  name: string,
  workspaceId: Collection['workspaceId'] = MAIN_WORKSPACE_ID,
): void => {
  collections().insert({ id, workspaceId, name, createdAt: AT });
};

const membersOf = (id: CollectionId): FrameId[] =>
  frames()
    .list({ collection: id, limit: 50 })
    .items.map((frame) => frame.id)
    .toSorted();

const memberRows = (): number =>
  Number(database.db.prepare('SELECT COUNT(*) AS n FROM collection_frames').get()?.n);

describe('makeSqliteCollections', () => {
  it('keeps names unique per workspace, lists in the order made with counts of active frames, and renames', () => {
    insertFrame(1, 1);
    insertFrame(1, 2, 'trashed');
    add(colId('a'), 'Cast');
    database.db.exec(
      `INSERT INTO workspaces (id, name, kind, position, created_at) VALUES ('${WORK}', 'Work', 'normal', 1, '${AT}')`,
    );
    add(colId('b'), 'Cast', WORK);
    expect(() => {
      add(colId('c'), 'Cast');
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }));

    expect(collections().put(colId('a'), [idOf(11), idOf(12)])).toEqual([idOf(11), idOf(12)]);
    expect(collections().put(colId('a'), [idOf(11)])).toEqual([]);
    expect(
      collections()
        .list()
        .map((one) => [one.id, one.workspaceId, one.count]),
    ).toEqual([
      [colId('a'), MAIN_WORKSPACE_ID, 1],
      [colId('b'), WORK, 0],
    ]);
    expect(
      collections()
        .list(WORK)
        .map((one) => one.id),
    ).toEqual([colId('b')]);

    collections().rename(colId('a'), 'People');
    expect(collections().findById(colId('a'))).toMatchObject({ name: 'People', count: 1 });
    expect(() => {
      collections().rename(colId('zz'.padEnd(10, 'z')), 'Someone');
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
    expect(collections().take(colId('a'), [idOf(11), idOf(12)])).toEqual([idOf(11), idOf(12)]);
  });

  it('lists the frames of a collection newest first, across projects, and folds nothing it does not hold', () => {
    insertFrame(1, 1);
    insertFrame(1, 2);
    insertFrame(2, 1);
    add(colId('a'), 'Об’єкти');
    collections().put(colId('a'), [idOf(11), idOf(21)]);
    expect(
      frames()
        .list({ collection: colId('a'), status: 'active', versions: 'main' })
        .items.map((frame) => frame.id),
    ).toEqual([idOf(21), idOf(11)]);
    expect(frames().list({ collection: colId('a'), projectId: 'prj_bbbbbbbbbb' }).items).toEqual(
      [],
    );
  });

  it('removes with its list and leaves the frames', () => {
    insertFrame(1, 1);
    add(colId('a'), 'Стилі');
    collections().put(colId('a'), [idOf(11)]);
    collections().remove(colId('a'));
    expect(collections().list()).toEqual([]);
    expect(memberRows()).toBe(0);
    expect(frames().findById(idOf(11))?.status).toBe('active');
    expect(() => {
      collections().remove(colId('a'));
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });

  it('follows the card when its main passes to another version or a new main replaces it', () => {
    insertFrame(1, 1);
    insertFrame(1, 2, 'active', { cardId: idOf(11), asMain: false });
    add(colId('a'), 'Версії');
    collections().put(colId('a'), [idOf(11)]);

    frames().setMain(idOf(12));
    expect(membersOf(colId('a'))).toEqual([idOf(12)]);

    insertFrame(1, 3, 'active', { cardId: idOf(11) });
    expect(membersOf(colId('a'))).toEqual([idOf(13)]);
  });

  it("ends with the frame's purge, and keeps a trashed frame for its restore", () => {
    insertFrame(1, 1);
    insertFrame(1, 2);
    add(colId('a'), 'Усе');
    collections().put(colId('a'), [idOf(11), idOf(12)]);

    const trashed = frames().findById(idOf(11));
    frames().update({ ...trashed, status: 'trashed' } as NonNullable<typeof trashed>);
    expect(memberRows()).toBe(2);
    expect(collections().findById(colId('a'))?.count).toBe(1);

    frames().update({ ...trashed, status: 'purged' } as NonNullable<typeof trashed>);
    expect(memberRows()).toBe(1);
    expect(membersOf(colId('a'))).toEqual([idOf(12)]);
  });

  it("ends with its project's delete: a removal takes the lists of every frame, a burial those of the frames it deletes", () => {
    insertFrame(1, 1);
    insertFrame(1, 2, 'trashed');
    add(colId('a'), 'Проєкт');
    collections().put(colId('a'), [idOf(11), idOf(12)]);

    makeSqliteProjects(database.db).bury('prj_aaaaaaaaaa', AT);
    expect(memberRows()).toBe(1);
    expect(frames().findById(idOf(12))?.status).toBe('trashed');

    makeSqliteProjects(database.db).remove('prj_aaaaaaaaaa');
    expect(memberRows()).toBe(0);
    expect(
      collections()
        .list()
        .map((one) => one.count),
    ).toEqual([0]);
  });

  it("ends with its workspace's removal, with the lists of its collections", () => {
    insertFrame(1, 1);
    database.db.exec(
      `INSERT INTO workspaces (id, name, kind, position, created_at) VALUES ('${WORK}', 'Work', 'normal', 1, '${AT}')`,
    );
    add(colId('b'), 'Робочі', WORK);
    add(colId('a'), 'Основні');
    collections().put(colId('b'), [idOf(11)]);
    collections().put(colId('a'), [idOf(11)]);

    makeSqliteWorkspaces(database.db).remove(WORK);

    expect(
      collections()
        .list()
        .map((one) => one.id),
    ).toEqual([colId('a')]);
    expect(memberRows()).toBe(1);
  });
});
