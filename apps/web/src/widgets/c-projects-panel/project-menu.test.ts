import { describe, expect, it } from 'vitest';

import { workspaceMark } from '../../entities/workspace/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { fakeWorkspace } from '../../testing/fake-workspaces.ts';
import { projectMenuEntries } from './project-menu.ts';

import type { MenuItem } from '../../shared/ui/index.ts';

const menu = w().web.widgets.cProjectsPanel.menu;
const actRows = w().web.features.frameActions.rows;
const place = w().web.entities.workspace.menu;
const busyWord = w().web.entities.workspace.delete.busy;

/** The two rows (and their divider) that place a project first or last in its section, after the pin. */
const PLACE = [
  { value: 'to-start', label: place.toStart, icon: 'order-first' },
  { value: 'to-end', label: place.toEnd, icon: 'order-last' },
  'sep',
];
const PIN = { value: 'pin', label: menu.pin, icon: 'pin' };
const RENAME = { value: 'rename', label: w().web.shared.ui.rename, icon: 'rename', kbd: 'F2' };
const PURGE = {
  label: actRows.purge,
  kbd: 'Shift+Del',
  danger: true,
  icon: 'delete-forever',
};

describe('projectMenuEntries', () => {
  it('on the PC lists «Закріпити», «Перейменувати» [F2], the divider, and «У кошик» [Del] last, which reads «Видалити назавжди» in red while Shift is held', () => {
    const entries = projectMenuEntries({ canDelete: true, busy: false, pinned: false });

    expect(entries).toEqual([
      PIN,
      ...PLACE,
      RENAME,
      'sep',
      {
        value: 'delete',
        label: actRows.trash,
        icon: 'trash',
        danger: true,
        kbd: 'Del',
        shifted: PURGE,
      },
    ]);
  });

  it('gives the anonymous session’s project, which has no trash, «Видалити назавжди» alone', () => {
    const entries = projectMenuEntries({
      canDelete: true,
      busy: false,
      pinned: false,
      purgeOnly: true,
    });

    expect(entries.at(-1)).toEqual({
      value: 'delete',
      ...PURGE,
    });
  });

  it('hides the placing row that would do nothing, and the divider with the last of them', () => {
    const base = { canDelete: false, busy: false, pinned: false };
    const values = (entries: ReturnType<typeof projectMenuEntries>): string[] =>
      entries.map((entry) =>
        typeof entry === 'string' ? entry : 'value' in entry ? entry.value : '',
      );
    expect(values(projectMenuEntries({ ...base, atFirst: true }))).toEqual([
      'pin',
      'to-end',
      'sep',
      'rename',
    ]);
    expect(values(projectMenuEntries({ ...base, atLast: true }))).toEqual([
      'pin',
      'to-start',
      'sep',
      'rename',
    ]);
    expect(values(projectMenuEntries({ ...base, atFirst: true, atLast: true }))).toEqual([
      'pin',
      'rename',
    ]);
  });

  it('puts «Відкріпити» with the crossed pin first on a pinned project', () => {
    expect(projectMenuEntries({ canDelete: true, busy: false, pinned: true })[0]).toEqual({
      value: 'unpin',
      label: menu.unpin,
      icon: 'pin-off',
    });
  });

  it('for a guest of the Wi-Fi has the pin and the rename, no delete', () => {
    expect(projectMenuEntries({ canDelete: false, busy: false, pinned: false })).toEqual([
      PIN,
      ...PLACE,
      RENAME,
    ]);
  });

  it('keeps the delete row in its place, disabled with «Іде генерація», while a job of the project runs', () => {
    const entries = projectMenuEntries({ canDelete: true, busy: true, pinned: false });

    expect(entries.at(-1)).toEqual({
      value: 'delete',
      label: actRows.trash,
      icon: 'trash',
      danger: true,
      kbd: 'Del',
      shifted: PURGE,
      disabled: true,
      meta: busyWord,
    });
  });

  it('keeps the delete row disabled with the reason while the gallery moves, and a job’s reason wins', () => {
    const base = { canDelete: true, pinned: false, moving: true };

    expect(projectMenuEntries({ ...base, busy: false }).at(-1)).toMatchObject({
      disabled: true,
      meta: w().web.shared.lib.conflictLines.moving,
    });
    expect(projectMenuEntries({ ...base, busy: true }).at(-1)).toMatchObject({
      meta: busyWord,
    });
  });
});

describe('projectMenuEntries — «Змінити теку…»', () => {
  const relocate = { value: 'relocate', label: w().common.changeFolder, icon: 'folder-gear' };

  it('is drawn on the PC after the rows and before the divider, and for a guest too only when allowed', () => {
    const entries = projectMenuEntries({
      canDelete: true,
      busy: false,
      pinned: false,
      canRelocate: true,
    });
    expect(entries.slice(5, 7)).toEqual([relocate, 'sep']);
    expect(
      projectMenuEntries({ canDelete: false, busy: false, pinned: false, canRelocate: true }),
    ).toContainEqual(relocate);
  });

  it('is not drawn where the folder is not the user’s to change (the Wi-Fi, the anonymous session)', () => {
    expect(projectMenuEntries({ canDelete: true, busy: false, pinned: false })).not.toContainEqual(
      relocate,
    );
  });
});

describe('projectMenuEntries — «Перемістити в простір…»', () => {
  it('lists each target workspace with its own icon in grey and a stripe of its colour, then the name', () => {
    const moon = { ...fakeWorkspace('Moon', 1), icon: 'moon', color: 'violet' } as const;
    const plain = fakeWorkspace('Plain', 2);
    const entries = projectMenuEntries({
      canDelete: false,
      busy: false,
      pinned: false,
      moveTargets: [moon, plain],
    });
    const folder = entries.find(
      (entry) => typeof entry !== 'string' && 'children' in entry,
    ) as MenuItem;
    expect(folder).toMatchObject({ value: 'move' });
    const rows = folder.children ?? [];
    expect(rows).toEqual([
      {
        value: `move:${moon.id}`,
        label: 'Moon',
        icon: workspaceMark(moon).icon,
        stripe: 'violet',
      },
      {
        value: `move:${plain.id}`,
        label: 'Plain',
        icon: workspaceMark(plain).icon,
        stripe: 'grey',
      },
    ]);
    // a stripe and a tile exclude each other
    expect(rows.every((row) => typeof row !== 'string' && !('hue' in row))).toBe(true);
  });
});
