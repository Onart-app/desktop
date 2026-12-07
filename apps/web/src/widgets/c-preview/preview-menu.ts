import { frameMenuEntries, trashMenuEntries } from '../../features/frame-actions/index.ts';
import { tidyEntries } from '../../shared/ui/index.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';
import type { ActRefusals, FrameHold } from '../../features/frame-actions/index.ts';
import type { Vote } from '@onart/contracts';

/** The row of the gallery's menu that means nothing on an open frame: it is open already. */
const NOT_HERE: ReadonlySet<string> = new Set(['open']);

/** What the open frame and the page allow besides its vote and its model (see `previewMenuEntries`). */
export interface PreviewMenuRows {
  /** The frame is in the trash: the trash view's menu. */
  trash?: { canPurge: boolean } | null;
  /** This device may delete for good: on a live frame «У кошик» then reads «Видалити назавжди» while Shift is held. Default false. */
  canPurge?: boolean;
  /** The frame carries a request (`hasParams`): false for an imported picture. Default true. */
  hasRequest?: boolean;
  /** This page can put a picture on the clipboard. */
  canCopyImage?: boolean;
  /** This page can put text on the clipboard: the prompt and the seed can be copied. Default true. */
  canCopyText?: boolean;
  /** What holds the open frame now (`useFrameHold`): the acts it blocks are left out. Default none. */
  held?: FrameHold | null;
  /** A collection's own view is open: «Прибрати з добірки» follows «До добірки…». Default false. */
  inCollection?: boolean;
  /** The viewer was opened from «Обране» or a collection: «Відкрити в колекції» opens the frame's own project. Default false. */
  elsewhere?: boolean;
  /** The frame is in «Обране»: the row reads «Прибрати з обраного». */
  favorite?: boolean;
  /** The picture can join the parameters panel's references now: false leaves «У референси» out. Default true. */
  canRef?: boolean;
  /** The language model is free: false leaves «Промт із зображення» out. Default true. */
  canDescribe?: boolean;
  /** The model list is read: false leaves «Застосувати параметри» out. Default true. */
  canParams?: boolean;
  /** The frame is below 2048 on its long side. */
  canUpscale?: boolean;
  /** The parameters panel's model has a mode that repaints an area: «Правити ділянку» is drawn. Default false. */
  canInpaint?: boolean;
  /** The open frame repeats another on another model and that frame is still there: «Порівняти з оригіналом» is drawn. Default false. */
  canCompareOriginal?: boolean;
  /** The acts that apply to the open frame but cannot act now (`actRefusals`): their rows stand disabled with the reason and the way out. Default none. */
  refused?: ActRefusals;
  /**
   * The anonymous session: no votes, no «Обране», no «У кошик»; «Зберегти в колекцію…» (it has no key here)
   * replaces «Показати в теці», which is not offered, and the red «Видалити» ends the list (on the phone too).
   */
  anonymous?: boolean;
}

/** The trash view's menu for the one open frame (`previewMenuEntries` with `trash` given). */
function trashEntries(canPurge: boolean, phone: boolean, rows: PreviewMenuRows): MenuEntry[] {
  const { hasRequest = true, canCopyImage = true, anonymous = false } = rows;
  const { canCopyText = true, held = null } = rows;
  const { canParams = true } = rows;
  return trashMenuEntries(1, {
    sheet: phone,
    canPurge,
    anonymous,
    canCopyImage,
    canCopyText,
    held,
    canParams,
    withRequest: hasRequest ? 1 : 0,
  });
}

/** What a frame's menu assumes of the open frame and the page when `PreviewMenuRows` does not say. */
const ROW_DEFAULTS = {
  hasRequest: true,
  canCopyImage: true,
  canCopyText: true,
  canUpscale: true,
  canRef: true,
  canDescribe: true,
  canParams: true,
  anonymous: false,
  favorite: false,
  canPurge: false,
  inCollection: false,
  elsewhere: false,
  canInpaint: false,
  canCompareOriginal: false,
  held: null,
} as const;

/** The gallery's menu for the one open frame (`previewMenuEntries` with no `trash`). */
function frameEntries(
  vote: Vote | undefined,
  canRefine: boolean,
  phone: boolean,
  rows: PreviewMenuRows,
): MenuEntry[] {
  const { favorite, hasRequest, ...flags } = { ...ROW_DEFAULTS, ...rows };
  return frameMenuEntries(1, {
    ...flags,
    allLiked: vote === 'like',
    allDisliked: vote === 'dislike',
    allFavorite: favorite,
    sheet: phone,
    canDetail: canRefine,
    withRequest: hasRequest ? 1 : 0,
  });
}

/**
 * The right-click menu of the open frame (the same menu wherever the frame appears): the gallery's menu for one frame without
 * «Відкрити», with the same keys (the preview has a key for every row it shows, bar «До добірки…» and «Прибрати з добірки»,
 * which have none anywhere). What the gallery hides («Деталізувати» where the model cannot: `canRefine`) is
 * `frameMenuEntries`' own filter, the only one. Groups stay split by dividers, with none at the ends or doubled. On the phone
 * (`phone`) the rows that only work on the PC are left out and no row has keys, as in the gallery's sheet. `rows` says what the
 * open frame and the page allow, as for the gallery's menu: a frame in the trash (`trash` given) gets the trash view's menu for one
 * frame instead (`trashMenuEntries`: the same subset of actions, «Відновити» and, last and red, «Видалити назавжди» while
 * `trash.canPurge`, the PC alone); a frame with no request (`hasRequest` false: an imported picture, or a procedure's: upscale, cut-out) drops the rows it has no data for, `canCopyImage`
 * false (a page with no clipboard) drops «Копіювати зображення», `canUpscale` false (a frame of 2048 or more)
 * drops «Збільшити до 2048». In the anonymous session (`anonymous`) the votes, «Обране» and «У кошик» are not offered;
 * «Зберегти в колекцію…» and «Видалити» are, on the phone's sheet too.
 */
export function previewMenuEntries(
  vote: Vote | undefined,
  canRefine: boolean,
  phone = false,
  rows: PreviewMenuRows = {},
): MenuEntry[] {
  const { trash = null } = rows;
  const all =
    trash !== null
      ? trashEntries(trash.canPurge, phone, rows)
      : frameEntries(vote, canRefine, phone, rows);
  // a divider the filter leaves at an edge or doubled goes with `tidyEntries`, the menu's own rule
  return tidyEntries(
    all.filter(
      (entry) => typeof entry === 'string' || !('value' in entry) || !NOT_HERE.has(entry.value),
    ),
  );
}

/**
 * The right-click menu on one side of a comparison: the gallery's strip (the votes, «Обране» and «У кошик» for that frame), then
 * «Відкрити», which shows that side alone. `vote` and `favorite` are the marks of the frame clicked, not of the open one.
 */
export function compareSideEntries(
  vote: Vote | undefined,
  favorite: boolean,
  held: FrameHold | null = null,
): MenuEntry[] {
  const all = frameMenuEntries(1, {
    allLiked: vote === 'like',
    allDisliked: vote === 'dislike',
    allFavorite: favorite,
    held,
  });
  const kept = all.filter(
    (entry) =>
      typeof entry !== 'string' &&
      'value' in entry &&
      (entry.strip === true || entry.value === 'open'),
  );
  const strip = kept.filter((entry) => typeof entry !== 'string' && 'strip' in entry);
  return [...strip, 'sep', ...kept.filter((entry) => !strip.includes(entry))];
}
