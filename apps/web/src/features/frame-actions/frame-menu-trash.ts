import { w } from '../../shared/i18n/index.ts';

import { entriesOf, GROUPS, hiddenRows, MANY, row, rowWords } from './frame-menu-rows.ts';

import type { FrameRow, MenuHiding } from './frame-menu-rows.ts';
import type { MenuEntry } from '../../shared/ui/index.ts';
import type { FrameActionId } from './frame-action-id.ts';

/** «Відновити», the trash view's own row. */
export const RESTORE_ROW = row('restore', () => w().common.restore, 'restore', MANY);
/** «Видалити назавжди», the trash view's last row, red. */
export const PURGE = row('purge', () => rowWords().purge, 'delete-forever', {
  shortcut: 'frame.trash',
  many: true,
  danger: true,
});

/** «Зберегти в колекцію…», the anonymous session's «Перемістити…». */
export const KEEP = row('move', () => rowWords().keepInCollection, 'project-move', MANY);
/** «Видалити», the anonymous session's «У кошик»: the frame goes for good. */
const REMOVE = row('trash', () => w().common.delete, 'delete-forever', {
  many: true,
  danger: true,
});

/** The part of the menu's options the trash view's menu reads (the flags of `MenuHiding` it has rows for, and the layout). */
export interface TrashMenuOptions extends Pick<
  MenuHiding,
  'canCopyImage' | 'canCopyText' | 'anonymous' | 'held' | 'canParams'
> {
  /** The phone's sheet: no keycaps. */
  sheet?: boolean;
  /** This device may delete frames for good; a guest's menu has no such row. Default true. */
  canPurge?: boolean;
  /** How many of the frames carry a request; default: all. None: the rows of `NEEDS_REQUEST` are left out. */
  withRequest?: number;
}

/** The session's last group: the comment, «Зберегти в колекцію…» and the red «Видалити» (the frame goes at once, with «Скасувати»). */
export function sessionLastGroup(comment: FrameRow): FrameRow[] {
  return [comment, KEEP, REMOVE];
}

/** Actions the anonymous session does not have: the contact sheet, «Дублювати», the votes, «Обране» and the trash view's two. */
const NOT_IN_SESSION: ReadonlySet<FrameActionId> = new Set<FrameActionId>([
  'sheet',
  'duplicate',
  'crop',
  'like',
  'dislike',
  'favorite',
  'collect',
  'uncollect',
  'keep-only',
  'restore',
  'purge',
]);

/**
 * What an action means in the anonymous session: the contact sheet, the votes, «Обране» and the trash's «Відновити» / «Видалити назавжди» do
 * not exist there (null: the key does nothing), «У кошик» (`trash`, Del) is «Видалити», on every device; any other action
 * is itself.
 */
export function sessionAction(action: FrameActionId): FrameActionId | null {
  return NOT_IN_SESSION.has(action) ? null : action;
}

/**
 * What can be done to a frame in the trash view («Кошик»): look at it and take what it says or shows (open, the prompt, save,
 * the folder, copy the picture, the prompt or the seed, select all), put it back (`restore`) or delete it for good (`purge`). Making
 * a new frame from it (references, edit, detail, 2048, cut-out), the votes, a comment and «У кошик» itself do not apply.
 */
const IN_TRASH: ReadonlySet<FrameActionId> = new Set<FrameActionId>([
  'open',
  'prompt',
  'params',
  'save',
  'reveal',
  'copy-image',
  'copy-prompt',
  'copy-seed',
  'select-all',
  'restore',
  'purge',
]);

/**
 * What a key or a menu row means in the trash view: Del («У кошик» elsewhere) deletes for good here, an action that
 * works on a trashed frame is itself, any other is null (the key does nothing there).
 */
export function trashViewAction(action: FrameActionId): FrameActionId | null {
  if (action === 'trash') {
    return 'purge';
  }
  return IN_TRASH.has(action) ? action : null;
}

/**
 * The right-click menu of the trash view for `count` frames: the rows of the usual menu that work on a trashed frame, in
 * the same groups (the one-frame rows leave with a crowd, the phone's sheet drops «Виділити все» and every keycap), then
 * «Відновити» and, last and red, «Видалити назавжди» [Del]. `canPurge` is false for a guest on the Wi-Fi (the
 * server refuses `frames.purge` to another device), whose menu then has no such row; `canCopyImage` false drops the picture
 * copy where the page has no clipboard; `withRequest` 0 drops the rows a frame with no request has no data for.
 */
export function trashMenuEntries(count: number, options: TrashMenuOptions = {}): MenuEntry[] {
  const { sheet = false, canPurge = true, withRequest = count } = options;
  const hidden = hiddenRows(options);
  return entriesOf(
    [...GROUPS, canPurge ? [RESTORE_ROW, PURGE] : [RESTORE_ROW]],
    { count, sheet, withRequest },
    (row) => IN_TRASH.has(row.value) && !hidden.has(row.value),
  );
}
