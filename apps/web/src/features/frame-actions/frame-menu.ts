import { UPSCALE_LONG_SIDE } from '@onart/contracts';

import { longSideOf } from '../../entities/frame/index.ts';
import { notePressed, shortcutKeys, shortcutOf } from '../../shared/lib/index.ts';

import { isFrameAction } from './frame-action-id.ts';
import {
  entriesOf,
  FIXED_IDS,
  fixedRow,
  GROUPS,
  hiddenRows,
  MANY,
  ORDER_ROWS,
  row,
  rowWords,
} from './frame-menu-rows.ts';
import { KEEP, PURGE, RESTORE_ROW, sessionLastGroup, trashViewAction } from './frame-menu-trash.ts';

import type { IconName, MenuEntry, MenuShifted } from '../../shared/ui/index.ts';
import type { KeyPress, Keycaps } from '../../shared/lib/index.ts';
import type { ActRefusals } from './act-refusal.ts';
import type { FrameActionId } from './frame-action-id.ts';
import type { FrameRow, MenuHiding } from './frame-menu-rows.ts';

export { fitsCount, needsOneFrame, requestlessAction } from './frame-needs.ts';
export { compareLabel, canSheet, isOrderAction } from './frame-menu-rows.ts';
export { sessionAction, trashMenuEntries, trashViewAction } from './frame-menu-trash.ts';

/** Whether «Збільшити до 2048» has something to do on a frame of this size: its long side is below 2048. */
export function canUpscaleFrame(size: { width: number; height: number }): boolean {
  return longSideOf(size) < UPSCALE_LONG_SIDE;
}

/**
 * Splits the frames of a selection for «Збільшити до 2048»: `fit` are the ones with something to do (long side below 2048, or a size not
 * known yet: the studio decides), `skipped` how many are big enough already.
 */
export function splitUpscalable<T extends string>(
  ids: readonly T[],
  sizeOf: (id: T) => { width: number; height: number } | undefined,
): { fit: T[]; skipped: number } {
  const fit = ids.filter((id) => {
    const size = sizeOf(id);
    return size === undefined || canUpscaleFrame(size);
  });
  return { fit, skipped: ids.length - fit.length };
}

/** What «У кошик» reads while Shift is held: the same act for good, after the question. */
const FOR_GOOD: MenuShifted = {
  get label(): string {
    return PURGE.label;
  },
  kbd: shortcutKeys('frame.purge'),
  danger: true,
  icon: 'delete-forever',
};
/** The words of «Перемістити…», which the menu's row and the selection bar's button share. */
export const MOVE_WORDS = {
  get label(): string {
    return rowWords().move;
  },
  icon: 'project-move',
} as const;
const MOVE = row('move', () => MOVE_WORDS.label, MOVE_WORDS.icon, MANY);

/** What decides which rows of the frame menu are drawn besides the selection's size (and the flags of `MenuHiding`, which hide rows). */
export interface FrameMenuOptions extends MenuHiding {
  /** Every selected frame is liked already: the «Подобається» row shows its filled thumb (a toggle: it takes the like off). */
  allLiked: boolean;
  /** Every selected frame is disliked already: the «Не подобається» row shows its filled thumb. */
  allDisliked: boolean;
  /** Every selected frame is in «Обране» already: the row reads «Прибрати з обраного» with a filled star (a toggle, like the votes). Default false. */
  allFavorite?: boolean;
  /** A collection's own view is open: «Прибрати з добірки» is drawn after «До добірки…». Default false. */
  inCollection?: boolean;
  /** The phone's sheet: no PC-only rows and no keycaps. */
  sheet?: boolean;
  /**
   * How many of the selected frames carry a request (`hasParams`: not an imported picture); default: all.
   * None: the rows of `NEEDS_REQUEST` are left out; «Згенерувати ще раз» names this number, not the selection's.
   */
  withRequest?: number;
  /**
   * The frames sit in a project's own order: «На початок» and «У кінець» are drawn. Default false: «Обране», the trash and the
   * preview's menu have the time order and no such rows.
   */
  canOrder?: boolean;
  /**
   * The anonymous session: no votes, no «Обране» and no «У кошик»; «Видалити» takes the
   * frame away for good (on the phone too: the server lets a session's own frames pass its PC-only guard), «Зберегти в колекцію…» is always there (it opens the dialog, which can make a project), and there is no
   * «Показати в теці» (Explorer would keep thumbnails).
   */
  anonymous?: boolean;
  /**
   * This device may delete frames for good: «У кошик» then reads «Видалити назавжди» in red [Shift+Del] while Shift is held
   *. Default false: a guest's, the phone's and the session's menus keep their one row.
   */
  canPurge?: boolean;
  /**
   * The acts that apply to the selection but cannot act now (`actRefusals`: no model of their kind installed, nothing to whiten): their rows
   * stay, disabled with the reason as their meta and the way out as their trailing button. Default none.
   */
  refused?: ActRefusals;
}

/** The words of the «Обране» toggle (menu row, tile, selection bar, viewer): what pressing it does, by whether the frame is in «Обране» already. */
export function favoriteLabel(inFavorites: boolean): string {
  return inFavorites ? rowWords().favoriteOff : rowWords().favoriteOn;
}

/** The «Обране» row: a toggle whose words and star follow whether every selected frame is in it already. */
function favoriteRow(all: boolean): FrameRow {
  return row('favorite', () => favoriteLabel(all), all ? 'favorite-filled' : 'favorite', MANY);
}

/**
 * The right-click menu for `count` frames (ui-controls): a strip of icon buttons on top (the two votes, «Обране» as a toggle each, their thumb
 * or star filled when every selected frame carries that vote, and «У кошик» in red), then [icon · verb · key text] rows in groups split by
 * dividers, «Копіювати ›» and «Порядок ›» as folders that open in place. The rows that need one frame are left out when several are
 * selected, and the others say how many they act on («У референси (3)»). On the phone's sheet (`sheet`) no row shows keys (there is no keyboard).
 * A row whose act applies but cannot act now stands disabled with its reason (`refused`); rows that never apply
 * are left out (ui-controls): «Деталізувати» where the frame's model cannot (`canDetail`), «Копіювати зображення» where the page has no
 * clipboard (`canCopyImage`), «Збільшити до 2048» on a frame that is big enough already (`canUpscale`);
 * the anonymous session's menu (`anonymous`) has no votes, no «Обране» and no «У кошик» but «Зберегти в колекцію…» and «Видалити»; and on
 * frames with no request (`withRequest` 0: an imported picture, a frame a procedure made) the rows they have no data for
 * (`NEEDS_REQUEST`); a crowd's «Згенерувати ще раз» says how many of them carry a request (`withRequest`).
 */
export function frameMenuEntries(count: number, options: FrameMenuOptions): MenuEntry[] {
  const { sheet = false, anonymous = false, withRequest = count, canOrder = false } = options;
  const hidden = hiddenRows(options);
  const groups = anonymous
    ? [...GROUPS, sessionLastGroup(COMMENT)]
    : [stripGroup(options), ...GROUPS, lastGroup(COMMENT, options)];
  const entries = entriesOf(
    groups,
    { count, sheet, withRequest, refused: options.refused },
    (row) => !hidden.has(row.value) && (canOrder || !ORDER_ROWS.has(row.value)),
  );
  return withImageRows(entries, options.imageInputs ?? [], hidden.has('ref'));
}

/** The value of a named input's row: `image:<name>`, which the gallery answers with the `image` intent. */
const IMAGE_ROW_PREFIX = 'image:';

/** The name of the named input a menu row's value stands for, or null for any other row. */
export function imageRowName(value: string): string | null {
  return value.startsWith(IMAGE_ROW_PREFIX) ? value.slice(IMAGE_ROW_PREFIX.length) : null;
}

/** Whether a menu entry is the row of `value` (the dividers are plain strings). */
const hasValue = (entry: MenuEntry, value: string): boolean =>
  typeof entry === 'object' && 'value' in entry && entry.value === value;

/**
 * The menu with a row per named input of the panel's model («Як контроль»): «У референси» and those rows stand together in the folder
 * «Як референс ›» (where «У референси» is hidden, the folder holds the input rows alone); a model with no named input keeps the one row.
 * Without the references' row they open the group it would have opened: rows beside «Промт у поле» when there is none.
 */
function withImageRows(
  entries: MenuEntry[],
  inputs: readonly { name: string; label: string }[],
  noRef: boolean,
): MenuEntry[] {
  if (inputs.length === 0) {
    return entries;
  }
  const rows: MenuEntry[] = inputs.map(({ name, label }) => ({
    value: `${IMAGE_ROW_PREFIX}${name}`,
    label: rowWords().asInput(label.toLowerCase()),
    icon: 'ref-add',
  }));
  const at = entries.findIndex((entry) => hasValue(entry, 'ref'));
  const folder = (children: MenuEntry[]): MenuEntry => ({
    value: 'as-reference',
    label: rowWords().asReference,
    icon: 'ref-add',
    action: true,
    children,
  });
  if (at >= 0) {
    return [
      ...entries.slice(0, at),
      folder([...entries.slice(at, at + 1), ...rows]),
      ...entries.slice(at + 1),
    ];
  }
  const params = entries.findIndex((entry) => hasValue(entry, 'prompt'));
  return noRef && params >= 0
    ? [...entries.slice(0, params), folder(rows), ...entries.slice(params)]
    : entries;
}

/** «Коментар…»: focuses the viewer's comment field; the menu's row and the viewer's own words share it. */
const COMMENT = row('comment', () => rowWords().comment, 'comment');

/** «До добірки…»: opens the list of the workspace's collections; no key, since a key cannot pick from a list. */
const COLLECT = row('collect', () => rowWords().collect, 'collection', { ...MANY, shortcut: null });
/** «Прибрати з добірки», in a collection's own view: the frames leave this collection and stay everywhere else. */
const UNCOLLECT = row('uncollect', () => rowWords().uncollect, 'subtract', {
  ...MANY,
  shortcut: null,
});

/** «У кошик», the red button at the strip's end. */
const TRASH = row('trash', () => rowWords().trash, 'trash', { many: true, danger: true });

/**
 * The strip at the menu's top in a normal project (`strip` rows, drawn as icon buttons side by side): the two votes, «Обране» and «У кошик»
 * (which reads «Видалити назавжди» while Shift is held, where the device may). Each vote and the star show filled when every selected frame has it.
 */
function stripGroup({
  allLiked,
  allDisliked,
  allFavorite = false,
  canPurge = false,
  sheet = false,
}: FrameMenuOptions): FrameRow[] {
  const like = row('like', () => rowWords().like, allLiked ? 'thumb-up-filled' : 'thumb-up', MANY);
  const dislike = row(
    'dislike',
    () => rowWords().dislike,
    allDisliked ? 'thumb-down-filled' : 'thumb-down',
    MANY,
  );
  const trash = canPurge && !sheet ? { ...TRASH, shifted: FOR_GOOD } : TRASH;
  return [like, dislike, favoriteRow(allFavorite), trash].map((one) => ({ ...one, strip: true }));
}

/**
 * The menu's last group in a normal project: the comment, «До добірки…» (and, inside a collection, «Прибрати з добірки»),
 * «Перемістити…» (its dialog can always make a project) and, last, «Залишити лише цей»: the request's other frames go to the
 * trash, and what removes stands last.
 */
function lastGroup(comment: FrameRow, { inCollection = false }: FrameMenuOptions): FrameRow[] {
  return [comment, COLLECT, ...(inCollection ? [UNCOLLECT] : []), MOVE, fixedRow('keep-only')];
}

const WORDS: ReadonlyMap<FrameActionId, FrameRow> = new Map(
  [
    ...FIXED_IDS.map(fixedRow),
    COMMENT,
    COLLECT,
    UNCOLLECT,
    row('like', () => rowWords().like, 'thumb-up'),
    row('dislike', () => rowWords().dislike, 'thumb-down'),
    favoriteRow(false),
    TRASH,
    RESTORE_ROW,
    PURGE,
    KEEP,
  ].map((one) => [one.value, one]),
);

/**
 * The label, icon and key the menu gives `action`, so that another surface (the viewer's row) never restates them
 * («Зберегти в колекцію…» for `move`).
 */
export function frameActionWords(action: FrameActionId): {
  label: string;
  icon: IconName;
  /** The keycaps of its shortcut, where it has one. */
  kbd?: Keycaps;
  /** The destructive action. */
  danger?: true;
} {
  const found = WORDS.get(action);
  if (found?.icon === undefined) {
    throw new Error(`No menu row for the frame action ${action}`);
  }
  return {
    label: found.label,
    icon: found.icon,
    ...(found.kbd === undefined ? {} : { kbd: found.kbd }),
    ...(found.danger === true ? { danger: true as const } : {}),
  };
}

/**
 * The frame action a row of the shortcuts list runs in the gallery, or null (the arrows and «Розширити виділення» are the gallery's own):
 * a `frame.<action>` row names its action, and the gallery's own «Відкрити» and «Виділити все» are theirs. Shift+Del (`frame.purge`)
 * deletes a live frame for good; `viewAction` says what it means where the frame cannot be deleted so.
 */
function actionOfRow(id: string): FrameActionId | null {
  const [group, name] = id.split('.');
  if (name === undefined) {
    return null;
  }
  if (group === 'frame') {
    return isFrameAction(name) ? name : null;
  }
  return group === 'gallery' && (name === 'open' || name === 'select-all') ? name : null;
}

/**
 * The action a key press stands for in the gallery, or null: the single keys of the menu (Пробіл, R, T, A, I,
 * E, C, V, D, 2, B, P, O, F, M, U (the trash view only), Del), Ctrl+Shift+S, Ctrl+C (the picture), Ctrl+Shift+C (the prompt), Shift+Alt+R and Ctrl+A.
 */
export function frameActionForKey(chord: KeyPress): FrameActionId | null {
  const id = shortcutOf(chord, 'gallery');
  const action = id === null ? null : actionOfRow(id);
  if (action !== null) {
    notePressed(chord, id);
  }
  return action;
}

/**
 * What a key means in a view of the gallery (or in the preview of a frame, `inTrash` by its status): in the trash
 * view `trashViewAction`, anywhere else the action itself — except «Відновити» on U, which does nothing there. Shift+Del (`purge`)
 * on a live frame deletes it for good after the question; where Shift may not (`shiftForGood` false, `useShiftForGood`) it
 * changes nothing and it is Del's act, `trash`. Null: the key does nothing.
 */
export function viewAction(
  action: FrameActionId,
  inTrash: boolean,
  shiftForGood = true,
): FrameActionId | null {
  if (inTrash) {
    return trashViewAction(action);
  }
  if (action === 'purge') {
    return shiftForGood ? 'purge' : 'trash';
  }
  return action === 'restore' ? null : action;
}
