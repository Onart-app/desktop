import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeWorkspace } from '../../testing/fake-workspaces.ts';
import {
  chooseWorkspace,
  deleteFailure,
  keepPlaces,
  placeBack,
  workspaceDeleteWord,
  workspaceMenuEntries,
  workspaceRowEntries,
  workspaceOnScreen,
  workspaceRefusalProject,
  workspaceSettingsOf,
  WORKSPACE_ROW,
} from './workspaces.ts';

import type { Workspace } from '@onart/contracts';

const main: Workspace = { ...fakeWorkspace('Main'), id: MAIN_WORKSPACE_ID };
const work = fakeWorkspace('Work', 1);
const anonymous: Workspace = { ...fakeWorkspace('Session', 2), kind: 'anonymous' };

const valuesOf = (entries: ReturnType<typeof workspaceMenuEntries>): string[] =>
  entries.flatMap((entry) => (typeof entry === 'string' || 'head' in entry ? [] : [entry.value]));

describe('workspaceMenuEntries', () => {
  it('reads «Новий простір», every workspace in his order (the current one among them), «Анонімний сеанс» last — no rename, look or delete', () => {
    const styled: Workspace = { ...work, icon: 'gem', color: 'teal' };
    const entries = workspaceMenuEntries({ workspaces: [styled, main], currentId: main.id });

    expect(valuesOf(entries)).toEqual([
      WORKSPACE_ROW.add,
      styled.id,
      main.id,
      WORKSPACE_ROW.anonymous,
    ]);
    expect(entries[2]).toMatchObject({
      value: styled.id,
      icon: 'profile-detail',
      hue: 'teal',
    });
    // a workspace is a choice (it stands on the fill when current), never an action
    expect(entries[2]).not.toHaveProperty('action');
    expect(entries.filter((entry) => entry === 'sep')).toHaveLength(2);
    // the session's row is the hat on the grey tile, and ends with no button while no session lives
    expect(entries.at(-1)).toEqual({
      value: WORKSPACE_ROW.anonymous,
      label: w().web.shared.lib.seedNames.anonymousWorkspace,
      icon: 'incognito',
      hue: 'grey',
      action: true,
    });
  });

  it('ends the session’s row with the red end button while the session lives', () => {
    const entries = workspaceMenuEntries({
      workspaces: [main],
      currentId: main.id,
      sessionLive: true,
    });

    expect(entries.at(-1)).toMatchObject({
      value: WORKSPACE_ROW.anonymous,
      trail: {
        value: WORKSPACE_ROW.end,
        label: w().web.entities.workspace.menu.endSession,
        icon: 'trash',
      },
    });
  });

  it('in the session lists every workspace and «Новий простір» only: the session is on screen, so it has no row and no end row', () => {
    const entries = workspaceMenuEntries({ workspaces: [main, work], inSession: true });

    expect(valuesOf(entries)).toEqual([WORKSPACE_ROW.add, main.id, work.id]);
  });

  it('lets the mouse drag a workspace and a long press ask for its place only while there are two or more', () => {
    const order = () => Promise.resolve(true);
    const many = workspaceMenuEntries({ workspaces: [main, work], currentId: main.id, order });
    const alone = workspaceMenuEntries({ workspaces: [main], currentId: main.id, order });

    expect(many[3]).toMatchObject({ value: work.id, more: 'ask' });
    expect(many[3]).toHaveProperty('drag');
    expect(alone[2]).not.toHaveProperty('drag');
  });

  it('offers «На початок» unless a workspace is first and «У кінець» unless it is last, and puts it back where it stood', () => {
    const third = fakeWorkspace('Personal', 2);
    const list = [main, work, third];

    expect(valuesOf(workspaceRowEntries(list, main.id))).toEqual(['to-end']);
    expect(valuesOf(workspaceRowEntries(list, work.id))).toEqual(['to-start', 'to-end']);
    expect(valuesOf(workspaceRowEntries(list, third.id))).toEqual(['to-start']);
    expect(valuesOf(workspaceRowEntries([main], main.id))).toEqual([]);
    expect(placeBack(list, work.id)).toEqual({ before: third.id });
    expect(placeBack(list, third.id)).toEqual({ after: work.id });
    expect(placeBack([main], main.id)).toBeUndefined();
  });

  it('ends a workspace row’s own menu with the rename and, after a divider, the red delete', () => {
    const entries = workspaceRowEntries([main, work], work.id, { rename: true, remove: true });

    expect(valuesOf(entries)).toEqual(['to-start', 'rename', 'remove']);
    expect(entries.at(-2)).toBe('sep');
    expect(entries.at(-1)).toMatchObject({ value: 'remove', danger: true });
    expect(valuesOf(workspaceRowEntries([main], main.id, { rename: true }))).toEqual(['rename']);
    expect(valuesOf(workspaceRowEntries([main], main.id))).toEqual([]);
  });

  it('asks for a row’s menu on every row when the owner has settings, and drags only among two or more', () => {
    const alone = workspaceMenuEntries({ workspaces: [main], currentId: main.id, settings: true });
    const without = workspaceMenuEntries({ workspaces: [main], currentId: main.id });

    expect(alone[2]).toMatchObject({ value: main.id, more: 'ask' });
    expect(alone[2]).not.toHaveProperty('drag');
    expect(without[2]).not.toHaveProperty('more');
  });
});

describe('the workspace on screen', () => {
  it('is the one remembered on this device; a missing or deleted one falls back to the first', () => {
    expect(chooseWorkspace([main, work], work.id)?.id).toBe(work.id);
    expect(chooseWorkspace([main, work], null)?.id).toBe(main.id);
    expect(chooseWorkspace([main, work], 'wsp_gone000000')?.id).toBe(main.id);
    expect(chooseWorkspace(undefined, work.id)).toBeNull();
  });

  it('never offers the anonymous session', () => {
    expect(chooseWorkspace([anonymous, main], anonymous.id)?.id).toBe(main.id);
  });

  it('follows the project in the route, waits for the projects, and returns to the choice when the project is gone', () => {
    const list = [main, work];

    expect(workspaceOnScreen(list, main.id, { workspaceId: work.id })?.id).toBe(work.id);
    expect(workspaceOnScreen(list, main.id, 'wait')).toBeNull();
    expect(workspaceOnScreen(list, work.id, null)?.id).toBe(work.id);
  });
});

describe('the anonymous session on screen', () => {
  it('is on screen through its project and is never the device’s choice', () => {
    const list = [main, anonymous];

    expect(workspaceOnScreen(list, main.id, { workspaceId: anonymous.id })?.id).toBe(anonymous.id);
    expect(workspaceOnScreen(list, anonymous.id, null)?.id).toBe(main.id);
    // the side views («Кошик», «Усе вподобане») name it in the route; a named workspace that is gone is ignored
    expect(workspaceOnScreen(list, main.id, null, anonymous.id)?.id).toBe(anonymous.id);
    expect(workspaceOnScreen([main], main.id, null, anonymous.id)?.id).toBe(main.id);
  });
});

describe('the workspaces «Зберегти в колекцію…» offers', () => {
  const third = fakeWorkspace('Personal', 3);

  it('are the user’s own, the one chosen last first and the rest in their order, never the session', () => {
    const list = [main, work, anonymous, third];

    expect(keepPlaces(list, third.id).map((one) => one.name)).toEqual(['Personal', 'Main', 'Work']);
    // nothing remembered, or the remembered one is gone: the plain order
    expect(keepPlaces(list, null).map((one) => one.name)).toEqual(['Main', 'Work', 'Personal']);
    expect(keepPlaces(list, anonymous.id).map((one) => one.name)).toEqual([
      'Main',
      'Work',
      'Personal',
    ]);
    expect(keepPlaces(undefined, null)).toEqual([]);
  });
});

describe('workspaceMenuEntries settings buttons', () => {
  it('ends each workspace row with the grey settings button of that workspace, and no other row', () => {
    const entries = workspaceMenuEntries({
      workspaces: [main, work],
      currentId: main.id,
      sessionLive: true,
      settings: true,
    });

    expect(entries[3]).toMatchObject({
      value: work.id,
      trail: {
        value: `settings:${work.id}`,
        label: w().web.entities.workspace.menu.settings,
        icon: 'settings',
        quiet: true,
        hover: true,
      },
    });
    expect(workspaceSettingsOf(`settings:${work.id}`)).toBe(work.id);
    expect(workspaceSettingsOf(work.id)).toBeNull();
    expect(
      entries
        .filter((entry) => typeof entry !== 'string' && 'trail' in entry)
        .map((entry) => (entry as { value: string }).value),
    ).toEqual([main.id, work.id, WORKSPACE_ROW.anonymous]);
  });

  it('draws no settings button unless the owner can open the popover', () => {
    const entries = workspaceMenuEntries({ workspaces: [main, work], currentId: main.id });

    expect(entries[2]).not.toHaveProperty('trail');
  });
});

describe('workspaceDeleteWord', () => {
  const refusal = (reason: string) => ({ data: { reason } });

  it('words a refused delete by its reason and leaves any other failure plain', () => {
    const words = w().web.entities.workspace.delete;
    expect(workspaceDeleteWord(refusal('root-missing'))).toBe(words.rootMissing);
    expect(workspaceDeleteWord(refusal('not-empty'))).toBe(words.notEmpty);
    expect(workspaceDeleteWord(refusal('last'))).toBe(words.failed);
    expect(workspaceDeleteWord(new Error('offline'))).toBe(words.failed);
    expect(workspaceDeleteWord({ code: 'CONFLICT', data: { reason: 'moving' } })).toBe(
      w().web.shared.lib.conflictLines.moving,
    );
  });
});

describe('a delete that stopped midway', () => {
  const midway = { data: { project: 'prj_0000000099' } };

  it('names the project it made though its refusal has no reason, and says to ask again', () => {
    expect(workspaceRefusalProject(midway)).toBe('prj_0000000099');
    expect(workspaceRefusalProject({ data: { reason: 'busy', projects: ['banner'] } })).toBeNull();
    expect(workspaceRefusalProject(new Error('offline'))).toBeNull();
    expect(workspaceDeleteWord(midway)).toBe(w().web.entities.workspace.delete.retry);
  });

  it('keeps the project of a step refused midway, and tells the refusal of the project itself from it', () => {
    const chunk = {
      code: 'INVALID_INPUT',
      data: { reason: 'not-trashed', ids: ['frm_1'], project: 'prj_0000000099' },
    };
    expect(
      deleteFailure({ code: 'INVALID_INPUT', data: { project: 'prj_0000000099' } }),
    ).toMatchObject({ project: 'prj_0000000099', projectRefused: false });
    expect(deleteFailure(chunk)).toMatchObject({
      project: 'prj_0000000099',
      projectRefused: false,
    });
    expect(
      deleteFailure({
        code: 'INVALID_INPUT',
        data: { reason: 'not-in-target', project: 'prj_0000000099' },
      }),
    ).toMatchObject({ project: 'prj_0000000099', projectRefused: true });
  });

  it('words a refused purge chunk (`not-trashed`) as the same retry, and a busy project as busy', () => {
    expect(workspaceDeleteWord({ data: { reason: 'not-trashed', ids: ['frm_1'] } })).toBe(
      w().web.entities.workspace.delete.retry,
    );
    expect(workspaceDeleteWord({ data: { reason: 'busy', projects: ['banner'] } })).toBe(
      w().web.entities.workspace.delete.busy,
    );
  });
});
