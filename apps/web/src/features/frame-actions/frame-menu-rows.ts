import { COMPARED_FRAMES } from '../../entities/frame/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { shortcutKeys } from '../../shared/lib/index.ts';

import { refusedItem } from './act-refusal.ts';
import { heldActions } from './frame-hold.ts';
import { fitsCount, NEEDS_REQUEST } from './frame-needs.ts';

import type { IconName, MenuEntry } from '../../shared/ui/index.ts';
import type { ActRefusals } from './act-refusal.ts';
import type { FrameActionId } from './frame-action-id.ts';
import type { FrameHold } from './frame-hold.ts';

/** A menu row of a frame action. */
export type FrameRow = Extract<MenuEntry, { value: string }> & {
  value: FrameActionId;
  /** The row also works on a selection of several frames and then names how many. */
  many?: boolean;
};

/** A row that opens a folder of frame rows in place («Копіювати ›», «Порядок ›»); it is drawn only while a row inside is. */
interface FolderRow {
  folder: string;
  label: string;
  icon: IconName;
  rows: readonly FrameRow[];
}

/** A row of a menu group: an action, or a folder of actions. */
export type GroupRow = FrameRow | FolderRow;

const isFolder = (one: GroupRow): one is FolderRow => 'folder' in one;

/** What a row adds to its value, label and icon. */
interface RowMore {
  /** The row works on a selection of several frames. */
  many?: true;
  /** The destructive row. */
  danger?: true;
  /** The shortcut whose keycaps the row shows; `frame.<value>` unless told, `null` for a row with no key. */
  shortcut?: string | null;
}

/**
 * A menu row: the action, its words and icon, and the keycaps of its shortcut. The keycaps are read each time the row is read
 * (`kbd` is a getter), so a menu built after the one-letter switch changed shows the keys as they are now.
 */
export function row(
  value: FrameActionId,
  label: string | (() => string),
  icon: IconName,
  { shortcut = `frame.${value}`, ...more }: RowMore = {},
): FrameRow {
  const built: FrameRow = { value, label: '', icon, ...more };
  // a getter, like `kbd`: the rows of the module-scope groups read their words at each menu, so a switch of language reaches them
  Object.defineProperty(built, 'label', {
    get: () => (typeof label === 'string' ? label : label()),
    enumerable: true,
  });
  if (shortcut !== null) {
    Object.defineProperty(built, 'kbd', { get: () => shortcutKeys(shortcut), enumerable: true });
  }
  return built;
}

export const MANY = { many: true } as const;

/** The rows that place frames in the project's own order: drawn only where the gallery has one (`FrameMenuOptions.canOrder`). */
export const ORDER_ROWS: ReadonlySet<string> = new Set(['to-start', 'to-end']);

/** Whether `action` places frames at the start or the end of the gallery. */
export function isOrderAction(action: FrameActionId): action is 'to-start' | 'to-end' {
  return ORDER_ROWS.has(action);
}

/** The words, icon and extras of the rows of the frame menu's fixed groups (`GROUP_ORDER`). */
export const rowWords = () => w().web.features.frameActions.rows;

const FIXED_ROWS = {
  open: [() => rowWords().open, 'preview', { shortcut: 'gallery.open' }],
  // a row and no key: rare, and drawn only in the views that gather frames of several projects
  'open-in-project': [() => rowWords().openInCollection, 'project', { shortcut: null }],
  ref: [() => rowWords().ref, 'ref-add', MANY],
  prompt: [() => rowWords().prompt, 'prompt-insert'],
  params: [() => rowWords().params, 'params-apply'],
  // opens a second menu of the other installed models; a pick asks the frame's request on it at once. A row and no key
  'other-model': [() => rowWords().otherModel, 'models', { shortcut: null }],
  // the viewer on the frame against the frame it repeats on another model (the comparison); drawn only where that frame still exists (`canCompareOriginal`)
  'compare-original': [() => rowWords().compareOriginal, 'preview', { shortcut: null }],
  describe: [() => rowWords().describe, 'describe'],
  edit: [() => rowWords().edit, 'edit'],
  // the area mode of the viewer; drawn only where the parameters panel's model has a mode for it (`FrameMenuOptions.canInpaint`)
  inpaint: [() => w().common.editArea, 'edit-area'],
  variants: [() => rowWords().variants, 'variants', MANY],
  detail: [() => rowWords().detail, 'detail'],
  // the viewer's area mode with the brush on the detail kind; a row and no key, in the second level of «Деталізувати»
  'detail-areas': [() => rowWords().detailAreas, 'edit-area', { shortcut: null }],
  upscale: [() => rowWords().upscale, 'upscale', MANY],
  // opens a second menu (×2, ×4, a typed long side); a row and no key, like «Вибілити фон»
  'upscale-to': [() => rowWords().upscaleTo, 'upscale', { ...MANY, shortcut: null }],
  // the viewer's crop mode on one finished frame; a row and no key; hidden in the trash (not in `IN_TRASH`) and in the session (`hiddenRows`)
  crop: [() => rowWords().crop, 'crop', { shortcut: null }],
  cutout: [() => rowWords().cutout, 'cutout', MANY],
  // «Вибілити фон» and «Контактний аркуш» have a row and no key: rare acts
  whiten: [() => rowWords().whiten, 'whiten', { ...MANY, shortcut: null }],
  // «Очистити кадр»: the picked restorer cleans JPEG blocks, noise or blur at the frame's size; a row and no key, like «Вибілити фон»
  clean: [() => rowWords().clean, 'clean', { ...MANY, shortcut: null }],
  // a copy beside each frame, with every parameter and no marks; hidden in the trash and the session (the studio refuses both)
  duplicate: [() => w().common.duplicate, 'duplicate', MANY],
  save: [() => rowWords().save, 'save', MANY],
  sheet: [() => rowWords().contactSheet, 'sheet', { ...MANY, shortcut: null }],
  // no row in the menu (its key and the viewer's «⋯» keep it): the words are the menu's all the same
  reveal: [() => rowWords().reveal, 'folder-open'],
  'copy-image': [() => rowWords().copyImage, 'copy'],
  'copy-prompt': [() => w().common.copyPrompt, 'copy'],
  // the seed has a row and no key
  'copy-seed': [() => rowWords().copySeed, 'copy', { shortcut: null }],
  'select-all': [() => rowWords().selectAll, 'select-all', { shortcut: 'gallery.select-all' }],
  // the request's other frames go to the trash under one undo; drawn only where the frame has company in its request (`canKeepOnly`)
  'keep-only': [() => w().common.keepOnly, 'trash'],
  'to-start': [() => rowWords().toStart, 'order-first', MANY],
  'to-end': [() => rowWords().toEnd, 'order-last', MANY],
} satisfies Partial<Record<FrameActionId, readonly [() => string, IconName, RowMore?]>>;

/** The actions of the fixed groups. */
export type FixedId = keyof typeof FIXED_ROWS;

/** The actions of the fixed rows, in the order they are declared. */
export const FIXED_IDS = Object.keys(FIXED_ROWS) as FixedId[];

/** A folder of the menu: its words and icon, the rows it holds and the words a row has inside it where they differ from its own. */
interface FolderSpec {
  label: string;
  icon: IconName;
  rows: readonly FixedId[];
  inside?: Partial<Record<FixedId, () => string>>;
}

/** The folders of the menu and the rows each holds. */
const FOLDERS = {
  copy: {
    get label() {
      return w().common.copy;
    },
    icon: 'copy',
    rows: ['copy-image', 'copy-prompt', 'copy-seed'],
  },
  order: {
    get label() {
      return w().common.order;
    },
    icon: 'order-first',
    rows: ['to-start', 'to-end'],
  },
  // «Деталізувати» opens the whole-frame act (its row, reading «Увесь кадр» inside) and the areas
  detailing: {
    get label() {
      return rowWords().detail;
    },
    icon: 'detail',
    rows: ['detail', 'detail-areas'],
    inside: { detail: () => rowWords().detailWhole },
  },
  // the acts that change a frame's pixels, which a frame meets rarely; the keys of «Збільшити до 2048» and «Вирізати фон» still act
  process: {
    get label() {
      return rowWords().process;
    },
    icon: 'upscale',
    rows: ['upscale', 'upscale-to', 'crop', 'cutout', 'whiten', 'clean'],
  },
} as const satisfies Record<string, FolderSpec>;

/** A group's member: an action of the fixed rows, or a folder. */
type GroupMember = Exclude<FixedId, 'reveal' | 'select-all'> | `folder:${keyof typeof FOLDERS}`;

/** What «Відкрити» reads over exactly two frames, for what it then does: the comparison (the menu's row and the selection bar's button). */
export const compareLabel = (): string => rowWords().compare;

/** The frame menu's groups but the last (the votes and trash, which depend on the selection), in the mockup's order. */
const GROUP_ORDER: readonly (readonly GroupMember[])[] = [
  ['open', 'open-in-project'],
  ['ref', 'prompt', 'params', 'other-model', 'compare-original', 'describe', 'edit', 'inpaint'],
  ['variants', 'folder:detailing', 'folder:process'],
  ['duplicate', 'save', 'sheet', 'folder:copy', 'folder:order'],
];

/** A member of a group as its row. */
function memberRow(member: GroupMember): GroupRow {
  if (member.startsWith('folder:')) {
    const folder = FOLDERS[member.slice('folder:'.length) as keyof typeof FOLDERS];
    return {
      folder: member.slice('folder:'.length),
      // read when asked: a destructured label would freeze the first language
      get label() {
        return folder.label;
      },
      icon: folder.icon,
      rows: folder.rows.map((id) => insideRow(id, 'inside' in folder ? folder.inside : undefined)),
    };
  }
  return fixedRow(member as FixedId);
}

/** The row of one of the fixed actions. */
export function fixedRow(value: FixedId): FrameRow {
  const [label, icon, more] = FIXED_ROWS[value];
  return row(value, label, icon, more);
}

/** The row of a fixed action inside a folder: its own words unless the folder says it reads otherwise there. */
function insideRow(value: FixedId, words: FolderSpec['inside']): FrameRow {
  const own = words?.[value];
  if (own === undefined) {
    return fixedRow(value);
  }
  const [, icon, more] = FIXED_ROWS[value];
  return row(value, own, icon, more);
}

export const GROUPS: readonly (readonly GroupRow[])[] = GROUP_ORDER.map((group) =>
  group.map(memberRow),
);

/**
 * Whether «Контактний аркуш» is offered at all, in the menu and the selection bar: on every device (the PC copies its path, another
 * device sees the picture), but not for a session's frames: the server refuses them (`anonymous`: the file would outlive them).
 */
export function canSheet(options: Pick<MenuHiding, 'anonymous'>): boolean {
  return options.anonymous !== true;
}

/** The flags both menus (the frame menu, the trash view's) read to leave rows out; each is in `FrameMenuOptions` / `TrashMenuOptions` as the menu offers it. */
export interface MenuHiding {
  /** «Деталізувати» can work (the frame's model, or for a picture from outside the panel's, has the mode and the profile); false hides the row. Default true. */
  canDetail?: boolean;
  /** The pictures can join the parameters panel's references now (the model takes them, the stack has room, one is new); false hides «У референси». Default true. */
  canRef?: boolean;
  /** The named picture inputs the panel's model takes (`useIntakeDoors`): a row each beside «У референси», `image:<name>`. Default none. */
  imageInputs?: readonly { name: string; label: string }[];
  /** The language model is free (the panel's `draft.helperBusy` is off); false hides «Промт із зображення». Default true. */
  canDescribe?: boolean;
  /** The model list is read, so the parameters can be applied; false hides «Застосувати параметри». Default true. */
  canParams?: boolean;
  /** The one selected frame is below 2048 on its long side; false hides «Збільшити до 2048». Default true. */
  canUpscale?: boolean;
  /**
   * The parameters panel's model has a mode that repaints an area (`maskModeOf`): only then «Правити ділянку» is drawn. Default false: a
   * view that does not read the panel's model offers no row.
   */
  canInpaint?: boolean;
  /**
   * The one selected frame repeats another frame on another model (`of`) and that frame is still there (`useOriginalOf`): only then
   * «Порівняти з оригіналом» is drawn. Default false: a view that does not read the frame offers no row.
   */
  canCompareOriginal?: boolean;
  /** This page can put a picture on the clipboard (`canCopyImage()`); false hides «Копіювати зображення». Default true. */
  canCopyImage?: boolean;
  /** This page can put text on the clipboard (`canCopyText()`); false hides «Копіювати промт» and «Копіювати сид». Default true. */
  canCopyText?: boolean;
  /**
   * The one selected frame stands in a request (a group of the grouped gallery) that made other frames: «Залишити лише цей» is drawn.
   * Default false.
   */
  canKeepOnly?: boolean;
  /**
   * The view gathers frames of several projects («Обране», a collection): «Відкрити в колекції» is drawn. Default false: a project's
   * own view, whose frames are in it already. The trash view's menu has no such row either way.
   */
  elsewhere?: boolean;
  /** The anonymous session: no «Показати в теці» (Explorer would keep thumbnails), no «Дублювати», no contact sheet. */
  anonymous?: boolean;
  /** What holds the selected frames now (`useFrameHold`): the acts it blocks (`isHeld`) are left out. Default none. */
  held?: FrameHold | null;
}

/**
 * The rows `options` leave out of a menu: «Деталізувати», «Збільшити до 2048», «Копіювати зображення», «Копіювати промт» and «Копіювати сид»
 * where their flag is false, «Контактний аркуш» where it is not offered (`canSheet`), «Відкрити в колекції» outside the views of several
 * projects (`elsewhere`) and in the session, where «Дублювати» is not offered either, and the acts a hold blocks (`held`).
 */
export function hiddenRows(options: MenuHiding): ReadonlySet<string> {
  const flags: Record<string, boolean | undefined> = {
    detail: options.canDetail,
    ref: options.canRef,
    describe: options.canDescribe,
    params: options.canParams,
    upscale: options.canUpscale,
    inpaint: options.canInpaint ?? false,
    'compare-original': options.canCompareOriginal ?? false,
    'copy-image': options.canCopyImage,
    'copy-prompt': options.canCopyText,
    'copy-seed': options.canCopyText,
    sheet: canSheet(options),
    duplicate: options.anonymous !== true,
    crop: options.anonymous !== true,
    'keep-only': options.canKeepOnly === true && options.anonymous !== true,
    'open-in-project': options.elsewhere === true && options.anonymous !== true,
  };
  const left = Object.keys(flags).filter((value) => flags[value] === false);
  return new Set<string>([...left, ...heldActions(options.held)]);
}

/** What a menu is laid out for: the selection's size, the phone's sheet, how many selected frames carry a request and the acts that apply but cannot act now. */
interface MenuLayout {
  count: number;
  sheet: boolean;
  withRequest: number;
  /** The acts that stand disabled with their reason (`refusedItem`: one form for every menu). Default none. */
  refused?: ActRefusals | undefined;
}

/** What a row reads over `count` frames: «Відкрити» over two is the comparison. */
function wordOf(row: FrameRow, count: number): string {
  return row.value === 'open' && count === COMPARED_FRAMES ? compareLabel() : row.label;
}

/** The menu row of an action row: its words counted over a crowd, a key only off the phone's sheet. */
function itemOf(whole: FrameRow, { count, sheet, withRequest, refused }: MenuLayout): MenuEntry {
  const { many, kbd, ...row } = whole;
  const refusal = refused?.[whole.value];
  const acts = whole.value === 'variants' ? withRequest : count;
  const counted = (label: string): string =>
    many === true && count > 1 && acts > 1 ? `${label} (${String(acts)})` : label;
  return {
    ...row,
    // a refused act's key does nothing, so its keycaps are not drawn
    ...(sheet || kbd === undefined || refusal !== undefined ? {} : { kbd }),
    ...(row.shifted === undefined
      ? {}
      : { shifted: { ...row.shifted, label: counted(row.shifted.label) } }),
    label: counted(wordOf(whole, count)),
    ...(refusal === undefined ? {} : refusedItem(refusal)),
  };
}

/**
 * Lays `groups` out as a menu: the rows `keep` accepts, the one-frame rows left out over a crowd (`count` > 1), a row that acts on a
 * selection saying how many it acts on («У референси (3)»; «Згенерувати ще раз» counts the frames with a request, `withRequest`), a key
 * only off the sheet, a folder drawn only with a row inside, groups split by separators and a group with no row left drawn not at all. A row whose
 * act applies but cannot act now (`layout.refused`) stays, disabled with its reason (`refusedItem`).
 */
export function entriesOf(
  groups: readonly (readonly GroupRow[])[],
  layout: MenuLayout,
  keep: (row: FrameRow) => boolean,
): MenuEntry[] {
  const { count, withRequest } = layout;
  const shown = (row: FrameRow): boolean =>
    keep(row) && (withRequest > 0 || !NEEDS_REQUEST.has(row.value)) && fitsCount(row.value, count);
  const entries: MenuEntry[] = [];
  for (const group of groups) {
    const rows = group.flatMap((member): MenuEntry[] => {
      if (!isFolder(member)) {
        return shown(member) ? [itemOf(member, layout)] : [];
      }
      const children = member.rows.filter(shown).map((one) => itemOf(one, layout));
      return children.length === 0
        ? []
        : [
            {
              value: member.folder,
              label: member.label,
              icon: member.icon,
              action: true,
              children,
            },
          ];
    });
    if (rows.length > 0) {
      entries.push(...(entries.length > 0 ? (['sep'] as const) : []), ...rows);
    }
  }
  return entries;
}
