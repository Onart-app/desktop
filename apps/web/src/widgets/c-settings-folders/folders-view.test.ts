import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeProject } from '../../testing/fake-studio.ts';
import { samePath } from '../../shared/lib/index.ts';
import { restFacts } from './folder-room.ts';
import { notesOf, projectsIn } from './folders-view.ts';

import type { NotesInput } from './folders-view.ts';
import type { FolderMoveStatus, GalleryMoveStatus } from '@onart/contracts';

const GIB = 1024 ** 3;

describe('paths', () => {
  it('compares like Windows: case, separators and a trailing one ignored', () => {
    expect(samePath('e:/Out/', 'E:\\out')).toBe(true);
    expect(samePath('E:\\out', 'E:\\outer')).toBe(false);
  });

  it('counts the projects that lie in the gallery, itself included, not a sibling with the same prefix', () => {
    const inside = fakeProject('a');
    const sibling = {
      ...fakeProject('b'),
      outputRoot: { win: 'E:\\outer\\b', wsl: '/mnt/e/outer/b' },
    };
    const itself = { ...fakeProject('c'), outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' } };
    expect(projectsIn([inside, sibling, itself], 'E:\\out')).toBe(2);
    expect(projectsIn([inside], 'e:/OUT/')).toBe(1);
    expect(projectsIn([inside], 'F:\\')).toBe(0);
  });
});

describe('notesOf: a folder row has four states only', () => {
  const idle: GalleryMoveStatus = { state: 'idle' };
  const input = (patch: Partial<NotesInput> = {}): NotesInput => ({
    refusal: null,
    choice: null,
    busy: false,
    room: { bytes: null, free: null },
    rest: [],
    move: idle,
    ...patch,
  });
  const ends = { from: 'E:\\out', to: 'F:\\New' };
  const moving: GalleryMoveStatus = {
    state: 'moving',
    ...ends,
    phase: 'copying',
    files: 10,
    filesDone: 5,
    bytes: 4 * GIB,
    bytesDone: GIB,
  };
  const done: GalleryMoveStatus = {
    state: 'done',
    ...ends,
    projects: 1,
    files: 2,
    bytes: 3,
    stayed: 0,
  };
  const failed: GalleryMoveStatus = {
    state: 'failed',
    ...ends,
    reason: 'x',
    cause: 'copy',
    copied: 0,
  };

  it('at rest it says what lies in the folder and the room on its drive, and nothing by default', () => {
    expect(notesOf(input())).toEqual({ kind: 'facts', parts: [] });
    const rest = restFacts({ bytes: Math.round(4.2 * GIB), free: 120 * GIB });
    const room = w().web.shared.lib.format.freeRoom;
    expect(rest).toEqual(['4,2GB', room('120,0GB')]);
    expect(restFacts({ bytes: null, free: 8 * GIB })).toEqual([room('8,0GB')]);
    expect(restFacts(undefined)).toEqual([]);
    expect(notesOf(input({ rest }))).toEqual({ kind: 'facts', parts: rest });
  });

  it('chosen with files: «У старій теці» with the size, else the count of projects, else bare', () => {
    const words = w().web.widgets.cSettingsFolders;
    const sized = notesOf(
      input({ choice: { projects: null }, room: { bytes: Math.round(3.9 * GIB), free: null } }),
    );
    expect(sized).toEqual({ kind: 'choice', left: words.inOld('3,9GB'), busy: false });
    expect(notesOf(input({ choice: { projects: 3 } }))).toMatchObject({
      left: words.inOld(`3 ${w().web.shared.lib.plural.collection(3)}`),
    });
    expect(notesOf(input({ choice: { projects: null } }))).toMatchObject({ left: words.inOldBare });
    expect(notesOf(input({ choice: { projects: 1 }, busy: true }))).toMatchObject({ busy: true });
  });

  it('moving: the bytes done of the total and the percent, and a stop until the folder in force switches', () => {
    expect(notesOf(input({ move: moving, choice: { projects: 3 }, refusal: 'x' }))).toEqual({
      kind: 'moving',
      value: 0.25,
      label: w().web.entities.galleryMove.moving,
      figures: [w().web.shared.lib.hubSlot.progress('1,0', '4,0GB'), '25%'],
      cancellable: false,
    });
    const own: FolderMoveStatus = { ...moving, kind: 'models', cancellable: true };
    expect(notesOf(input({ move: own }))).toMatchObject({ kind: 'moving', cancellable: true });
    const switching: FolderMoveStatus = { ...own, phase: 'switching', cancellable: false };
    expect(notesOf(input({ move: switching }))).toMatchObject({
      value: 1,
      cancellable: false,
      figures: [],
    });
  });

  it('a stop leaves no result line: the row is at rest again, with the facts of rest', () => {
    const stopped: FolderMoveStatus = {
      ...failed,
      kind: 'models',
      cause: 'cancelled',
      stayed: 0,
    } as never;
    expect(notesOf(input({ move: stopped, rest: ['4,2GB'] }))).toEqual({
      kind: 'facts',
      parts: ['4,2GB'],
    });
  });

  it('a broken move says why and offers the same pair again; a refusal comes before it', () => {
    expect(notesOf(input({ move: failed, busy: true }))).toEqual({
      kind: 'failed',
      reason: w().web.entities.galleryMove.copyFailed,
      busy: true,
    });
    expect(notesOf(input({ refusal: 'x', move: failed }))).toEqual({ kind: 'refusal', text: 'x' });
  });

  it('a done move is only the new path: no summary, no old folder, no «0 файлів»', () => {
    expect(notesOf(input({ move: done, rest: ['4,2GB'] }))).toEqual({
      kind: 'facts',
      parts: ['4,2GB'],
    });
    expect(notesOf(input({ move: { ...done, defaultNotSaved: true } }))).toEqual({
      kind: 'facts',
      parts: [w().web.widgets.cSettingsFolders.defaultKept],
    });
  });
});
