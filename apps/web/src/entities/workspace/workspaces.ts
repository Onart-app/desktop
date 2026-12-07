import { freeName, WorkspaceRefusalSchema } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import {
  errorCode,
  errorReason,
  nameTaken,
  refusalData,
  anonymousWorkspaceName,
  workspaceName,
} from '../../shared/lib/index.ts';
import { DEFAULT_WORKSPACE_COLOR, workspaceMark } from './look.ts';

import type {
  Project,
  ProjectId,
  Workspace,
  WorkspaceId,
  WorkspaceRefusal,
} from '@onart/contracts';
import type { MenuEntry, MenuItem, MenuPlace, MenuTrail } from '../../shared/ui/index.ts';

const words = () => w().web.entities.workspace;

/**
 * The values of the head menu's own rows; a workspace row's value is its id (`wsp_…`), which none of these can be.
 * `add` makes a workspace and opens its settings; `anonymous` is the row of the anonymous session, last; `end` is the end button
 * of that row, and of the session's head.
 */
export const WORKSPACE_ROW = {
  add: 'new',
  anonymous: 'anonymous',
  end: 'end-session',
} as const;

/** Whether `workspace` is the anonymous session's: a row that cannot be renamed, deleted or reached by a project. */
export function isAnonymous(workspace: Pick<Workspace, 'kind'> | null | undefined): boolean {
  return workspace?.kind === 'anonymous';
}

/** The name a workspace made without one gets: «Простір N», N the first number no workspace name takes (any letter case). */
export function newWorkspaceName(workspaces: readonly Workspace[]): string {
  return freeName(
    workspaces.map((workspace) => workspace.name),
    words().newName,
    { numbered: true },
  );
}

/**
 * The user's own workspaces in his order (the studio lists them highest place first, which is the order shown: the SPA never sorts them
 * again); the anonymous session is the anonymous flow's, never a row of the head menu.
 */
export function normalWorkspaces(workspaces: readonly Workspace[] | undefined): Workspace[] {
  return (workspaces ?? []).filter((workspace) => workspace.kind === 'normal');
}

/**
 * The place that puts workspace `id` back where it stands among `workspaces` (his order now): right before the one that follows it, else
 * right after the one before it. Undefined when it stands alone or is not there.
 */
export function placeBack(
  workspaces: readonly Workspace[],
  id: WorkspaceId,
): MenuPlace | undefined {
  const own = normalWorkspaces(workspaces);
  const at = own.findIndex((workspace) => workspace.id === id);
  const next = own[at + 1];
  const previous = own[at - 1];
  if (at < 0) {
    return undefined;
  }
  if (next !== undefined) {
    return { before: next.id };
  }
  return previous === undefined ? undefined : { after: previous.id };
}

/**
 * Whether a workspace name is another's (the studio's rule): the user's other workspaces count, the anonymous session does not. `except`
 * is the workspace being renamed, which may keep its own name in another letter case.
 */
export function workspaceNameTaken(
  workspaces: readonly Pick<Workspace, 'id' | 'name' | 'kind'>[] | undefined,
  except: WorkspaceId,
): (name: string) => boolean {
  return nameTaken(
    (workspaces ?? [])
      .filter((one) => one.id !== except && one.kind === 'normal')
      .map((one) => one.name),
  );
}

/**
 * The workspace the studio shows: the one remembered on this device, else (nothing remembered, or it was deleted) the
 * first. Null while the list is not there or empty.
 */
export function chooseWorkspace(
  workspaces: readonly Workspace[] | undefined,
  remembered: WorkspaceId | null,
): Workspace | null {
  const normal = normalWorkspaces(workspaces);
  return normal.find((workspace) => workspace.id === remembered) ?? normal[0] ?? null;
}

/**
 * The workspaces «Зберегти в колекцію…» offers: the user's own, the one this device chose last first (`remembered`, as
 * `chooseWorkspace` reads it), the others in their order. Empty when the list is not there.
 */
export function keepPlaces(
  workspaces: readonly Workspace[] | undefined,
  remembered: WorkspaceId | null,
): Workspace[] {
  const normal = normalWorkspaces(workspaces);
  const last = normal.find((workspace) => workspace.id === remembered);
  return last === undefined ? normal : [last, ...normal.filter((workspace) => workspace !== last)];
}

/** The row of a workspace in a menu: its icon on a tile of its colour. */
export function workspaceChoice(workspace: Workspace): MenuItem {
  const mark = workspaceMark(workspace);
  return {
    value: workspace.id,
    label: workspaceName(workspace),
    icon: mark.icon,
    hue: mark.hue,
  };
}

/** The end button of the session's row in the menu and of its head: it begins the question that ends the session. */
export const workspaceEnd = () =>
  ({
    value: WORKSPACE_ROW.end,
    label: words().menu.endSession,
    icon: 'trash',
  }) as const satisfies MenuTrail;

/** The value of a workspace row's settings button: this prefix and the workspace's id (the menu's values are unique). */
const SETTINGS_OF = 'settings:';

/** The workspace a settings button of a menu names (`workspaceMenuEntries`), or null for any other value. */
export function workspaceSettingsOf(value: string): WorkspaceId | null {
  return value.startsWith(SETTINGS_OF) ? (value.slice(SETTINGS_OF.length) as WorkspaceId) : null;
}

/** What decides the rows of the head menu. */
interface HeadMenuState {
  /** The user's workspaces in their order, the one on screen among them. */
  workspaces: readonly Workspace[];
  /** The workspace on screen (null: unknown, or the anonymous session): its row stands on the control fill, the menu's one chosen row. */
  currentId?: WorkspaceId | null;
  /** The head is the anonymous session's: there is no «Анонімний сеанс» to enter. */
  inSession?: boolean;
  /** The anonymous session lives (and the head is a workspace's): its row ends with the end button. */
  sessionLive?: boolean;
  /** The owner can open a workspace's settings popover from the menu: each workspace row ends with the grey settings button, shown on the row's hover. */
  settings?: boolean;
  /**
   * Puts a dragged workspace at a place (the owner sends `workspaces.order`) and answers whether the studio took it. Left out: the
   * rows cannot be dragged or asked for a place. With one workspace there is nothing to place either.
   */
  order?: (id: WorkspaceId, place: MenuPlace) => Promise<boolean>;
}

/** The value of «На початок» in the place menu of a workspace row (the phone's long press). */
export const WORKSPACE_FIRST_ROW = 'to-start';
/** The value of «У кінець» in the place menu of a workspace row. */
const WORKSPACE_LAST_ROW = 'to-end';
/** The value of «Перейменувати» in the row menu of a workspace: its settings popover opens with the name selected. */
export const WORKSPACE_RENAME_ROW = 'rename';
/** The value of «Видалити простір» in the row menu of a workspace: its delete wizard opens. */
export const WORKSPACE_REMOVE_ROW = 'remove';

/** What a workspace row's own menu holds besides the place rows. */
interface RowMenuState {
  /** «Перейменувати»: the owner can open the workspace's settings popover. */
  rename?: boolean;
  /** «Видалити простір», last and red: the owner can open the delete wizard (the PC, and not for the only workspace). */
  remove?: boolean;
}

/**
 * The menu of workspace `id` among `workspaces` (a right click, the menu key or a long press on its row): «На початок» unless it is first,
 * «У кінець» unless it is last (the phone's way to order; the drag is the mouse's, as the collections' is), then with `rename` «Перейменувати» (no key: F2 renames a focused collection row only),
 * then a divider and, last and red, with `remove` «Видалити простір» (the project row's form); empty when none applies.
 */
export function workspaceRowEntries(
  workspaces: readonly Workspace[],
  id: WorkspaceId,
  state: RowMenuState = {},
): MenuEntry[] {
  const rows: MenuEntry[] = [
    ...placeEntries(workspaces, id),
    ...(state.rename === true
      ? [
          {
            value: WORKSPACE_RENAME_ROW,
            label: w().web.shared.ui.rename,
            icon: 'rename',
          } satisfies MenuEntry,
        ]
      : []),
  ];
  return state.remove === true
    ? [
        ...rows,
        ...(rows.length > 0 ? ['sep' as const] : []),
        {
          value: WORKSPACE_REMOVE_ROW,
          label: words().look.remove,
          icon: 'trash',
          danger: true,
        } satisfies MenuEntry,
      ]
    : rows;
}

/** «На початок» unless workspace `id` is first, «У кінець» unless it is last; empty when it stands alone. */
function placeEntries(workspaces: readonly Workspace[], id: WorkspaceId): MenuEntry[] {
  const own = normalWorkspaces(workspaces);
  const at = own.findIndex((workspace) => workspace.id === id);
  if (at < 0 || own.length < 2) {
    return [];
  }
  return [
    ...(at === 0
      ? []
      : [
          { value: WORKSPACE_FIRST_ROW, label: words().menu.toStart, icon: 'order-first' } as const,
        ]),
    ...(at === own.length - 1
      ? []
      : [{ value: WORKSPACE_LAST_ROW, label: words().menu.toEnd, icon: 'order-last' } as const]),
  ];
}

/**
 * The row of a workspace to pick: its icon on a tile of its colour; with `settings` it ends with the grey settings button, shown while the row is
 * hovered or focused (always on touch); with `order` the mouse drags it among the workspaces; a right click or a long press asks for
 * the row's own menu (`workspaceRowEntries`) where it has one: its place with `order`, its rename and delete with `settings`.
 */
function workspaceRow(workspace: Workspace, state: HeadMenuState, orderable: boolean): MenuItem {
  const { order } = state;
  const drag =
    orderable && order !== undefined ? (place: MenuPlace) => order(workspace.id, place) : undefined;
  return {
    ...workspaceChoice(workspace),
    ...(drag !== undefined || state.settings === true ? { more: 'ask' as const } : {}),
    ...(state.settings === true
      ? {
          trail: {
            value: `${SETTINGS_OF}${workspace.id}`,
            label: words().menu.settings,
            icon: 'settings',
            quiet: true,
            hover: true,
          } satisfies MenuTrail,
        }
      : {}),
    ...(drag === undefined ? {} : { drag }),
  };
}

/**
 * The menu of a workspace head or the session's, a single choice that switches: «Новий простір» (it makes the
 * workspace at once and opens its settings), a divider, every workspace of the user in his order, each with its mark on its tile (the one
 * on screen on the control fill; in the session's head none is), a divider and, last outside the session, «Анонімний сеанс» (the hat on the grey
 * tile; it starts the session or enters the live one) — while the session lives that row ends with the end button, red (`trail`). With `settings`
 * every workspace row ends with a grey settings button too, shown on the row's hover (it opens that workspace's popover without switching
 * to it). With `order` the workspace rows can be dragged and asked for a place. The look is the settings popover's; renaming and deleting are too, and also a workspace row's own menu (`workspaceRowEntries`).
 */
export function workspaceMenuEntries(state: HeadMenuState): MenuEntry[] {
  const orderable = state.workspaces.length > 1;
  const groups: MenuEntry[][] = [
    [{ value: WORKSPACE_ROW.add, label: words().menu.newWorkspace, icon: 'add', action: true }],
    state.workspaces.map((workspace) => workspaceRow(workspace, state, orderable)),
    state.inSession === true
      ? []
      : [
          {
            value: WORKSPACE_ROW.anonymous,
            label: anonymousWorkspaceName(),
            icon: 'incognito',
            hue: DEFAULT_WORKSPACE_COLOR,
            action: true,
            ...(state.sessionLive === true ? { trail: workspaceEnd() } : {}),
          },
        ],
  ];
  return groups
    .filter((group) => group.length > 0)
    .flatMap((group, i): MenuEntry[] => (i === 0 ? group : ['sep', ...group]));
}

const deleteRefusalWords = (): Partial<Record<WorkspaceRefusal['reason'], string>> => ({
  'not-empty': words().delete.notEmpty,
  busy: words().delete.busy,
  'root-missing': words().delete.rootMissing,
});

/**
 * The short word of a failed delete: by its refusal's reason; a delete that stopped midway (its error names the project it made, or
 * a chunk of the trash was refused as `not-trashed`) says to ask again; a gallery on the move says so; any other failure is
 * «Не видалено».
 */
export function workspaceDeleteWord(error: unknown): string {
  if (errorCode(error) === 'CONFLICT' && errorReason(error) === 'moving') {
    return w().web.shared.lib.conflictLines.moving;
  }
  const reason = workspaceRefusalReason(error);
  const word = reason === null ? undefined : deleteRefusalWords()[reason];
  if (word !== undefined) {
    return word;
  }
  const midway = workspaceRefusalProject(error) !== null || errorReason(error) === 'not-trashed';
  return midway ? words().delete.retry : words().delete.failed;
}

/** Why a workspace call refused (`name-taken`, `not-empty`…), read from the error's typed `data`; null for any other failure. */
export function workspaceRefusalReason(error: unknown): WorkspaceRefusal['reason'] | null {
  const parsed = WorkspaceRefusalSchema.safeParse(refusalData(error));
  return parsed.success ? parsed.data.reason : null;
}

/** The parts of a refusal's `details` that need no `reason`: a failure midway carries the project it made, and nothing else. */
const MidwaySchema = WorkspaceRefusalSchema.pick({ project: true });

/**
 * The project a delete into one project made before it failed midway (`details.project`, which comes with no `reason`): the retry
 * names it in `fate.project`, so it fills the same project. Null when the error names none.
 */
export function workspaceRefusalProject(error: unknown): ProjectId | null {
  const parsed = MidwaySchema.safeParse(refusalData(error));
  return parsed.success ? (parsed.data.project ?? null) : null;
}

/** The projects (slugs) a `busy` or `root-missing` refusal names, or none. */
function workspaceRefusalProjects(error: unknown): string[] {
  const parsed = WorkspaceRefusalSchema.safeParse(refusalData(error));
  return parsed.success ? (parsed.data.projects ?? []) : [];
}

/**
 * The workspace the page shows: the one of the project in the route — the workspace follows the project —,
 * else the device's choice (`chooseWorkspace`). `project` is the route's project once the projects are known, `'wait'`
 * while they are not (the answer is then null, so no list is asked for the wrong workspace), null when the route names
 * none (or one that is gone). The anonymous session is never the device's choice: it is on screen through its project
 * or, in «Усе вподобане» / «Кошик», through `named` — the workspace the side view's route carries (`?ws=`); a `named` one that is
 * not in the list (the session has ended) is ignored.
 */
export function workspaceOnScreen(
  workspaces: readonly Workspace[] | undefined,
  remembered: WorkspaceId | null,
  project: Pick<Project, 'workspaceId'> | 'wait' | null,
  named: WorkspaceId | null = null,
): Workspace | null {
  if (project === 'wait') {
    return null;
  }
  const wanted = project === null ? named : project.workspaceId;
  const home = (workspaces ?? []).find((one) => one.id === wanted);
  return home ?? chooseWorkspace(workspaces, remembered);
}

/**
 * What the dialog says once «В одну колекцію» is ruled out because folders are missing: it names the change, and the folders
 * (slugs; none named: the plain word).
 */
export function missingFoldersNote(missing: readonly string[]): string {
  return words().delete.gatherImpossible(missing);
}

/** What a failed `workspaces.delete` leaves the dialog to say and remember. */
export interface DeleteFailure {
  /** The short word; for a missing folder `missingFoldersNote`. */
  note: string;
  /** The projects (slugs) whose folder is missing (`root-missing`), else null: «В одну колекцію» cannot work. */
  missing: readonly string[] | null;
  /** The project a delete into one project made before it stopped (a retry fills it), else null. */
  project: ProjectId | null;
  /** The refusal is about `project` itself (`refusesProject`): if the call named it, the retry must not name it again. */
  projectRefused: boolean;
}

/**
 * Whether the error refuses the project the call named as no live project of the target (`INVALID_INPUT`, the typed reason
 * `not-in-target`). A step refused midway also carries a project, but another reason or none: that project stands, and the retry fills it.
 */
function refusesProject(error: unknown): boolean {
  return errorCode(error) === 'INVALID_INPUT' && workspaceRefusalReason(error) === 'not-in-target';
}

/** Reads a failed `workspaces.delete` into what the dialog says (`note`) and keeps for the second press (`missing`, `project`). */
export function deleteFailure(error: unknown): DeleteFailure {
  const word = workspaceDeleteWord(error);
  const missing =
    workspaceRefusalReason(error) === 'root-missing' ? workspaceRefusalProjects(error) : null;
  return {
    note: missing === null ? word : missingFoldersNote(missing),
    missing,
    project: workspaceRefusalProject(error),
    projectRefused: refusesProject(error),
  };
}
