import { w } from '../../shared/i18n/index.ts';
import { workspaceMark } from '../../entities/workspace/index.ts';
import { frameActionWords } from '../../features/frame-actions/index.ts';
import { shortcutKeys, workspaceName } from '../../shared/lib/index.ts';

import type { Workspace, WorkspaceId } from '@onart/contracts';
import type { MenuEntry } from '../../shared/ui/index.ts';

/** «Видалити назавжди»: the frame menu's own words for it. */
const purgeLabel = (): string => frameActionWords('purge').label;

/** The value of the folder that holds the list of workspaces. */
const MOVE_ROW = 'move';
/** The value of «Змінити теку…», which opens the folder dialog. */
export const RELOCATE_ROW = 'relocate';
/** The value of the delete row: «У кошик», or «Видалити назавжди» while Shift is held. */
export const DELETE_ROW = 'delete';
const MOVE_TO = 'move:';
/** The values of «На початок» and «У кінець», which place the project first or last in its section. */
export const FIRST_ROW = 'to-start';
export const LAST_ROW = 'to-end';

/** What decides the rows of a project's menu. */
interface ProjectMenuOptions {
  /** This device may delete projects (the PC itself); any project, the sandbox too. */
  canDelete: boolean;
  /** A job of the project waits or runs: the delete row stays in its place but takes no pick. */
  busy: boolean;
  /** The gallery moves to another drive: the studio refuses a delete meanwhile, so the row stays, disabled with the reason. */
  moving?: boolean;
  /** The project is pinned: the first row unpins it, else it pins. */
  pinned: boolean;
  /** The workspaces the project can move to (every other normal one); with none the row is not drawn. */
  moveTargets?: readonly Workspace[];
  /**
   * «Змінити теку…» is drawn: this device is the PC (the folder is a path on it) and the project is not the anonymous
   * session's (its folder is the studio's own). A guest on the Wi-Fi and the session's project do not get the row.
   */
  canRelocate?: boolean;
  /** The project has no trash (the anonymous session's): its delete row is «Видалити назавжди» alone. */
  purgeOnly?: boolean;
  /** The project is the first row of its section: «На початок» does nothing there and is not drawn. */
  atFirst?: boolean;
  /** The project is the last row of its section: «У кінець» does nothing there and is not drawn. */
  atLast?: boolean;
}

/**
 * The project's place in its section (the phone's way to order, the drag is the mouse's): «На початок» unless it is first, «У кінець»
 * unless it is last; the divider gives them a group of their own, as the frame menu's; nothing when none would act.
 */
function placeRows(atFirst: boolean, atLast: boolean): MenuEntry[] {
  const rows: MenuEntry[] = [
    ...(atFirst
      ? []
      : [
          {
            value: FIRST_ROW,
            label: w().web.entities.workspace.menu.toStart,
            icon: 'order-first',
          } as const,
        ]),
    ...(atLast
      ? []
      : [
          {
            value: LAST_ROW,
            label: w().web.entities.workspace.menu.toEnd,
            icon: 'order-last',
          } as const,
        ]),
  ];
  return rows.length === 0 ? [] : [...rows, 'sep'];
}

/**
 * The right-click menu of a project row: «Закріпити» (`pin`) on a project of «Колекції» or
 * «Відкріпити» (`pin-off`) on a pinned one — the action it does, first —, «На початок», «У кінець» (the place in its section), «Перейменувати» [F2], «Перемістити в простір…»
 * (`project-move`, a folder holding `moveRows`; only while another workspace exists), «Змінити теку…» (`folder-gear`, the PC only
 * and not the anonymous session's project, `canRelocate`), then the inset divider and,
 * last, «У кошик» [Del] (the project comes back whole; while Shift is held it reads «Видалити назавжди» [Shift+Del], in red, and acts so)
 * — the anonymous session's project, which has no trash, has «Видалити назавжди» alone (`purgeOnly`). A guest on the Wi-Fi gets the pin, the rename and the move and no delete row (a control that cannot work here is not drawn);
 * while a job of the project waits or runs it is drawn disabled with «Іде генерація», because it becomes possible
 * later in the same menu (ui-controls). A project whose folder is gone carries no line of it here: its row's lost mark says it and «Змінити теку…» is the way out.
 */
export function projectMenuEntries({
  canDelete,
  busy,
  moving = false,
  pinned,
  moveTargets = [],
  canRelocate = false,
  purgeOnly = false,
  atFirst = false,
  atLast = false,
}: ProjectMenuOptions): MenuEntry[] {
  const pin: MenuEntry = pinned
    ? { value: 'unpin', label: w().web.widgets.cProjectsPanel.menu.unpin, icon: 'pin-off' }
    : { value: 'pin', label: w().web.widgets.cProjectsPanel.menu.pin, icon: 'pin' };
  const place = placeRows(atFirst, atLast);
  const rename: MenuEntry = {
    value: 'rename',
    label: w().web.shared.ui.rename,
    icon: 'rename',
    kbd: shortcutKeys('gallery.rename-project'),
  };
  const move: MenuEntry[] =
    moveTargets.length === 0
      ? []
      : [
          {
            value: MOVE_ROW,
            label: w().web.widgets.cProjectsPanel.menu.moveToWorkspace,
            icon: 'project-move',
            children: moveRows(moveTargets),
          },
        ];
  const relocate: MenuEntry[] = canRelocate
    ? [{ value: RELOCATE_ROW, label: w().common.changeFolder, icon: 'folder-gear' }]
    : [];
  if (!canDelete) {
    return [pin, ...place, rename, ...move, ...relocate];
  }
  return [
    pin,
    ...place,
    rename,
    ...move,
    ...relocate,
    'sep',
    deleteRow(holdOf(busy, moving), purgeOnly),
  ];
}

/**
 * The menu's delete row: «У кошик» [Del] with the frame menu's icon, which reads «Видалити назавжди» in red [Shift+Del] with its `delete-forever` icon
 * while Shift is held (`MenuItem.shifted`); the anonymous session's project has no trash, so its row is «Видалити назавжди» alone.
 * While a job of the project waits or runs, or the gallery moves, it keeps its place, disabled with the reason (`holdOf`).
 */
function deleteRow(hold: string | null, purgeOnly: boolean): MenuEntry {
  const purge = {
    label: purgeLabel(),
    kbd: shortcutKeys('gallery.delete-project'),
    danger: true,
    icon: 'delete-forever',
  } as const;
  const row: MenuEntry = purgeOnly
    ? { value: DELETE_ROW, ...purge }
    : {
        value: DELETE_ROW,
        label: w().web.features.frameActions.rows.trash,
        icon: 'trash',
        danger: true,
        kbd: shortcutKeys('gallery.trash-project'),
        shifted: purge,
      };
  return hold === null ? row : { ...row, disabled: true, meta: hold };
}

/** The rows of the folder «Перемістити в простір…»: one per workspace the project can go to, a stripe of its colour, its icon in the menu's grey, its name. */
function moveRows(targets: readonly Workspace[]): MenuEntry[] {
  return targets.map((workspace): MenuEntry => {
    const mark = workspaceMark(workspace);
    return {
      value: `${MOVE_TO}${workspace.id}`,
      label: workspaceName(workspace),
      icon: mark.icon,
      stripe: mark.hue,
    };
  });
}

/** The workspace a row of the move folder names, or null for any other row. */
export function moveTargetOf(value: string): WorkspaceId | null {
  return value.startsWith(MOVE_TO) ? (value.slice(MOVE_TO.length) as WorkspaceId) : null;
}

/** Why the delete row is refused now: a job of the project waits or runs, or the gallery moves; null when nothing holds it. */
function holdOf(busy: boolean, moving: boolean): string | null {
  if (busy) {
    return w().web.entities.workspace.delete.busy;
  }
  return moving ? w().web.shared.lib.conflictLines.moving : null;
}
