import { describe, expect, it } from 'vitest';

import { f, w } from '../../shared/i18n/index.ts';
import {
  DEFAULT_DELETE_CHOICE,
  deleteConfirmLabel,
  deleteFate,
  deleteSentence,
  gatheringName,
} from './delete-view.ts';

import type { ProjectId, WorkspaceContents, WorkspaceId } from '@onart/contracts';
import type { DeleteChoice, DeleteSentenceInput } from './delete-view.ts';

const INTO = 'wsp_0000000002' as WorkspaceId;
const MADE = 'prj_0000000099' as ProjectId;
/** What the sentences name the target and the new collection (test data). */
const TARGET = '«Work»';
const GATHER = 'Home';

const held = (change: Partial<WorkspaceContents> = {}): WorkspaceContents => ({
  projects: 3,
  frames: 12,
  trashed: 4,
  refs: 0,
  texts: 0,
  selections: 0,
  notes: 0,
  projectNotes: 0,
  trashNotes: 0,
  outside: [],
  ...change,
});

const sentence = (
  contents: WorkspaceContents,
  choice: Partial<DeleteChoice> = {},
  rest: Partial<DeleteSentenceInput> = {},
): string =>
  deleteSentence({
    contents,
    choice: { ...DEFAULT_DELETE_CHOICE, ...choice },
    intoName: choice.mode === 'move' ? 'Work' : null,
    gatherName: GATHER,
    ...rest,
  });

/** The sentence's own pieces, from the trees: the test composes what each branch must say. */
const say = () => w().web.entities.workspace.delete.sentence;
const plural = () => w().web.shared.lib.plural;
/** A count with its noun, as the sentences write it. */
const cnt = (count: number, noun: (n: number) => string): string =>
  `${f().digits(count)} ${noun(count)}`;
/** The sentence's parts closed with a full stop each. */
const stops = (...parts: string[]): string => parts.map((part) => `${part}.`).join(' ');

describe('deleteSentence', () => {
  it('says a purge: the frames and projects go for good, the trash with them', () => {
    const lead = say().deletedForever(
      say().framesOfProjects(cnt(12, plural().frame), cnt(3, plural().collectionGenitive)),
    );
    const trash = say().trashToo(say().fromTrash(cnt(4, plural().frame)));
    expect(sentence(held())).toBe(`${lead}, ${trash}.`);
  });

  it('adds the references and the folders outside the gallery to a purge, and leaves a zero part out', () => {
    const outside = [{ name: 'Banner', outputRoot: { win: 'D:\\out\\banner', wsl: '/mnt/d/out' } }];
    expect(sentence(held({ frames: 0, trashed: 0, refs: 2, outside }))).toBe(
      stops(
        say().deletedForever(cnt(3, plural().collectionAccusative)),
        say().deletedForever(cnt(2, plural().reference)),
        say().outsideFolders('«Banner» (D:\\out\\banner)'),
      ),
    );
  });

  it('says a move keeping the projects, with the trash moving too', () => {
    expect(sentence(held(), { mode: 'move', into: INTO })).toBe(
      `${say().movedTo(cnt(3, plural().collectionAccusative), TARGET)}, ${say().trashToo(say().fromTrash(cnt(4, plural().frame)))}.`,
    );
  });

  it('says where the trash goes by itself when the switch is off or nothing else moves', () => {
    const trash = say().fromTrash(cnt(4, plural().frame));
    expect(sentence(held(), { mode: 'move', into: INTO, trash: false })).toBe(
      `${say().movedTo(cnt(3, plural().collectionAccusative), TARGET)}, ${say().deletedForever(trash)}.`,
    );
    expect(sentence(held({ projects: 0, frames: 0 }), { mode: 'move', into: INTO })).toBe(
      stops(say().movedTo(trash, TARGET)),
    );
  });

  it('says a move into one project: the frames into a new project named after the workspace', () => {
    expect(sentence(held(), { mode: 'move', into: INTO, keep: 'one' })).toBe(
      `${say().movedInto(cnt(12, plural().frame), say().newCollection(GATHER, TARGET))}, ${say().trashToo(say().fromTrash(cnt(4, plural().frame)))}.`,
    );
  });

  it('words the references that may stay when they go into one project', () => {
    const place = say().newCollection(GATHER, TARGET);
    expect(sentence(held({ refs: 3 }), { mode: 'move', into: INTO, keep: 'one' })).toBe(
      `${say().movedInto(cnt(12, plural().frame), place)}, ${say().trashToo(say().fromTrash(cnt(4, plural().frame)))}. ${say().refsDuplicates(3)}.`,
    );
    expect(
      sentence(held({ frames: 0, trashed: 0, refs: 3 }), { mode: 'move', into: INTO, keep: 'one' }),
    ).toBe(stops(say().movedInto(cnt(3, plural().reference), place), say().duplicatesGo));
  });

  it('deletes emptied projects when there is no frame to gather', () => {
    expect(
      sentence(held({ frames: 0, trashed: 0, selections: 1 }), {
        mode: 'move',
        into: INTO,
        keep: 'one',
      }),
    ).toBe(
      stops(
        say().deletedNoFrames(cnt(3, plural().collectionAccusative)),
        say().deleted(cnt(1, plural().selection)),
      ),
    );
  });

  it('says a workspace that holds nothing is empty, the empty «Колекція» it keeps included, and names anything else', () => {
    const nothing = { projects: 1, frames: 0, trashed: 0 };
    expect(sentence(held(nothing))).toBe(say().empty);
    expect(sentence(held({ ...nothing, projects: 0 }))).toBe(say().empty);
    expect(sentence(held({ projects: 0, frames: 0 }))).toBe(
      stops(say().deletedForever(say().fromTrash(cnt(4, plural().frame)))),
    );
    expect(sentence(held({ ...nothing, selections: 1 }))).toBe(
      stops(
        say().deletedForever(cnt(1, plural().collectionAccusative)),
        say().deleted(cnt(1, plural().selection)),
      ),
    );
  });

  it('names the saved texts, the «добірки» and the board notes a purge takes', () => {
    expect(sentence(held({ frames: 0, trashed: 0, texts: 3, selections: 2, notes: 4 }))).toBe(
      stops(
        say().deletedForever(cnt(3, plural().collectionAccusative)),
        say().deletedForever(cnt(3, plural().savedText)),
        say().deleted(f().list([cnt(2, plural().selection), cnt(4, plural().boardNote)])),
      ),
    );
  });

  it('names only the board notes a move ends: those in moved projects and in a moved trash go along', () => {
    const notes = held({ trashed: 0, notes: 5, projectNotes: 3, trashNotes: 1 });
    const move = { mode: 'move', into: INTO } as const;
    const moved = say().movedTo(cnt(3, plural().collectionAccusative), TARGET);
    expect(sentence(notes, { ...move, keep: 'projects' })).toBe(
      stops(moved, say().deleted(cnt(1, plural().boardNote))),
    );
    expect(sentence(notes, { ...move, keep: 'projects', trash: false })).toBe(
      stops(moved, say().deleted(cnt(2, plural().boardNote))),
    );
    expect(
      sentence(held({ trashed: 0, notes: 3, projectNotes: 3 }), { ...move, keep: 'projects' }),
    ).toBe(stops(moved));
    expect(sentence(notes)).toContain(say().deleted(cnt(5, plural().boardNote)));
  });

  it('carries the texts into the one collection a delete gathers', () => {
    expect(
      sentence(held({ trashed: 0, texts: 2 }), { mode: 'move', into: INTO, keep: 'one' }),
    ).toBe(
      stops(
        say().movedInto(cnt(12, plural().frame), say().newCollection(GATHER, TARGET)),
        say().moved(cnt(2, plural().savedText)),
      ),
    );
  });
});

describe('deleteFate', () => {
  it('sends the fate each choice makes', () => {
    expect(deleteFate(DEFAULT_DELETE_CHOICE, null)).toEqual({ kind: 'purge' });
    expect(deleteFate({ mode: 'move', into: INTO, keep: 'projects', trash: true }, null)).toEqual({
      kind: 'move',
      into: INTO,
      keep: 'projects',
      trash: true,
    });
    expect(deleteFate({ mode: 'move', into: INTO, keep: 'one', trash: false }, null)).toEqual({
      kind: 'move',
      into: INTO,
      keep: 'one',
      trash: false,
    });
  });

  it('waits for a target when moving', () => {
    expect(deleteFate({ ...DEFAULT_DELETE_CHOICE, mode: 'move' }, null)).toBeNull();
  });

  it('names the project an earlier call made, only for one project and the same target', () => {
    const one: DeleteChoice = { mode: 'move', into: INTO, keep: 'one', trash: true };
    expect(deleteFate(one, { project: MADE, into: INTO })).toMatchObject({ project: MADE });
    expect(deleteFate(one, { project: MADE, into: 'wsp_0000000003' })).not.toHaveProperty(
      'project',
    );
    expect(
      deleteFate({ ...one, keep: 'projects' }, { project: MADE, into: INTO }),
    ).not.toHaveProperty('project');
  });

  it('names the danger button by what it does', () => {
    expect(deleteConfirmLabel(DEFAULT_DELETE_CHOICE)).toBe(w().web.entities.workspace.delete.purge);
    expect(deleteConfirmLabel({ ...DEFAULT_DELETE_CHOICE, mode: 'move' })).toBe(
      w().web.entities.workspace.delete.move,
    );
  });
});

describe('the dialog’s words', () => {
  it('names the new project after the workspace, or the one a failed call made', () => {
    const taken = [{ id: 'prj_0000000001' as ProjectId, name: 'Home' }];
    expect(gatheringName('Home', taken, null)).toBe('Home 2');
    const made = [...taken, { id: MADE, name: 'Home 2' }];
    expect(gatheringName('Home', made, { project: MADE, into: INTO })).toBe('Home 2');
  });
});
