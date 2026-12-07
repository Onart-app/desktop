import type { BrandMark } from '../c-provider-logo/brand-mark.ts';
import type { Provider, WorkspaceColor } from '@onart/contracts';
import type { FitTone } from '../c-fit-mark/fit-tone.ts';
import type { FitCard, ListMove, Keycaps } from '../../lib/index.ts';
import type { IconName } from '../icons/registry.ts';

/** What a slider row holds (`MenuItem.slider`). */
export interface MenuSliderSpec {
  current: number;
  min: number;
  max: number;
  step: number;
  /** What a double click restores. */
  defaultValue?: number;
}

interface MenuTrailBase {
  /** What `action` reports when the button is pressed; unique within the menu. */
  value: string;
  /** Its accessible name and tooltip. */
  label: string;
  /** Drawn grey (the secondary tone) instead of the red of a destructive act. */
  quiet?: boolean;
  /** Shown only while its row is hovered, or at the keyboard's place, on a mouse screen (always on touch and on the phone's sheet, as the «⋯» is); at rest the row ends bare. The button is there all along, so → still reaches it. */
  hover?: boolean;
  /** The menu stays open after the press (the owner changes the entries). */
  keep?: boolean;
}

/**
 * The button at a row's end (`MenuItem.trail`): an icon button, or a switch (a workspace's «Як загальний»): its state, drawn as a
 * `c-switch` in the square. A press is the trail's (`action` with its `value`); the owner flips the state and changes the entries,
 * and the row's own press picks the row.
 */
export type MenuTrail =
  | (MenuTrailBase & { icon: IconName; switch?: undefined })
  | (MenuTrailBase & { switch: boolean; icon?: undefined });

/** How a row reads while Shift is held (`MenuItem.shifted`). */
export interface MenuShifted {
  label: string;
  /** Its keycaps; absent when the other form has no key (the row's own keycaps then go too). */
  kbd?: Keycaps;
  /** The row's icon while Shift is held (`delete-forever` for «Видалити назавжди»); the row keeps its own when absent. */
  icon?: IconName;
  /** Drawn red. */
  danger: boolean;
}

/** What a menu pick carries to its owner (`action`): whether Shift was held. */
export interface MenuPick {
  shift: boolean;
}

/** Where a dragged row goes among the movable rows it stood with: right before or right after another of them. */
export type MenuPlace = { readonly before: string } | { readonly after: string };

/** One pickable row of a menu. */
export interface MenuItem {
  /** What `pick` reports; unique within the menu. */
  value: string;
  label: string;
  /** The row's icon, in the one slot: an action row's verb, a choice row's own mark (a workspace's tile, a view); a menu whose choice rows carry icons has no check column and fills its chosen row. */
  icon?: IconName;
  /** A provider's logo in the icon slot in place of an icon (a catalog's provider choice: its logo, as the provider gives it); the chosen row is filled as an icon row's is. */
  provider?: BrandMark;
  /** The logos of several providers as a stack in the icon slot (a provider choice's «Усі»: the sources it includes); the slot widens to the widest stack of the menu, so the labels stay level. */
  providers?: readonly Provider[];
  /** The icon stands on a tile of this colour (a workspace's own: `c-color-tile`, the glyph black), the one colour a menu icon takes; needs `icon`. */
  hue?: WorkspaceColor;
  /**
   * A 4 px stripe of this workspace colour before the icon slot, as tall as the icon and rounded, the row's usual gap to the icon; the icon
   * keeps the menu's own grey (no tile). It tells workspaces apart without a tile each (the move folder's rows). Exclusive with `hue`: a row takes one of the two.
   */
  stripe?: WorkspaceColor;
  /** The memory-fit mark: a coloured dot, the last cell of the meta so the marks of a menu stand in one column; `unknown` keeps its box empty. */
  fit?: FitTone;
  /** What the fit mark says on hover («більше за VRAM»); needs `fit`. */
  fitHint?: string;
  /** The figures of the card the mark's hover shows (`fitCard`) where the row has its need; absent: the words of `fitHint`. */
  fitCard?: FitCard;
  /** The right-hand meta in tabular figures; an array is joined by thin vertical dividers. */
  meta?: string | readonly string[];
  /** The shortcut, drawn as keycaps at the right edge (`Ctrl+Shift+S`). */
  kbd?: Keycaps;
  /** One of a group of choices that exclude each other, in a `multi` menu: it reads as a radio (`menuitemradio`), not a checkbox. */
  radio?: boolean;
  /** A destructive row: red, and last in its menu. */
  danger?: boolean;
  /**
   * The row is a switch (the head of a menu whose list depends on it, «Інший сервер»): its state, drawn as a switch at the row's end. A press is an action that leaves the menu open
   * (`keep` is implied); the caller flips the state and changes the entries.
   */
  switch?: boolean;
  /** A row that does something instead of choosing a value (an «Open folder» row after a divider). */
  action?: boolean;
  /**
   * A row that cannot act now but will in the same menu (a one-frame action over a selection of several): drawn in the
   * tertiary tone, it takes no pick; `meta` says why.
   */
  disabled?: boolean;
  /** A row that still picks but stands back in the tertiary tone until the pointer or the keyboard reaches it (a LoRA that does not fit the model); `meta` says why. */
  muted?: boolean;
  /** A tooltip with the whole text behind the label (a saved prompt's text); not on touch. */
  hint?: string;
  /**
   * What the option gives, in a few plain words: the row's tooltip on the PC (a `hint` of its own wins), and on the phone's sheet,
   * which has no hover, a second smaller line under the label, so the row is two lines tall. A row without words stays one line.
   */
  words?: string;
  /** An action row that does not close the menu (the caller changes the entries: a save, a view of its own). */
  keep?: boolean;
  /**
   * A folder: its rows replace the menu's while it is open (a «‹» row on top, ← and Esc step back out), drawn with a trailing
   * chevron. The menu keeps the level itself; a pick of a row inside is the pick of that row, and the folder reports nothing.
   */
  children?: readonly MenuEntry[];
  /**
   * The row is a button of the strip at the menu's top: consecutive `strip` rows stand side by side as icon buttons (the label is the
   * tooltip and the accessible name), each its own pick.
   */
  strip?: boolean;
  /**
   * A row with actions of its own: the row's right click, long press and arrow right ask for them (`ask`, `rowkey`).
   * `true` ends the row with a «⋯» on hover and focus (always on the phone); `'page'` ends it with an inward arrow in the same
   * square as a `trail`, at rest and on touch (the press applies, the arrow opens the row's page); `'ask'` draws no button of its
   * own (the row has its own end button already): only the right click, the menu key and the long press ask.
   */
  more?: boolean | 'page' | 'ask';
  /**
   * The mouse can drag the row to another place among the consecutive rows that have `drag` (its run: a divider or any other row ends
   * it); the rows glide apart as it moves and a drop calls this with the place it landed in. It answers whether the studio took it: the
   * place stays held on screen until the owner's `entries` follow (or it refuses). A finger and the keyboard order by the row's own
   * menu (`more: 'ask'`). A run of one row has nothing to drag: the owner leaves `drag` out.
   */
  drag?: (place: MenuPlace) => Promise<boolean>;
  /**
   * A second act of the row, a red square button with an icon at its end (the anonymous session's row ends it): a press on it
   * emits `action` with its own `value`, the row's own press its `value`; `label` is its accessible name and tooltip.
   */
  trail?: MenuTrail;
  /**
   * The row is a slider: a control that left its row for a «⋯» menu keeps its form. `value` is the id
   * `slide` reports; it is not a pick, and the menu stays open.
   */
  slider?: MenuSliderSpec;
  /**
   * What the row reads as while Shift is held («У кошик» is «Видалити назавжди»): the same act's other form, shown in place
   * so nothing is hidden. The pick then reports `{ shift: true }`; the owner does the other act.
   */
  shifted?: MenuShifted;
  /** The label is being renamed in place: the row is a name field (`rename`, `rename-end`). */
  editing?: boolean;
  /**
   * The label is a name field that is always there (an own profile's back row: [← · name · ✓], three separate things): the row's icon is
   * its press, a press on the field types. Enter or ✓ saves, a refusal keeps the text; the focus stays in the field after a save, and Esc on a
   * name nobody changed presses the row (a back row goes back), Esc on a typed one drops the text.
   */
  field?: MenuNameField;
  /** The row flashes twice (a saved prompt that was just saved or refused as a copy). */
  pulse?: boolean;
  /** The longest name the editing row takes. */
  maxlength?: number;
}

/** The name field of a row (`MenuItem.field`); the row's `label` is the stored name it shows. */
export interface MenuNameField {
  /** The input's accessible name. */
  label: string;
  /** The longest name. */
  maxlength: number;
  /** The ✓'s accessible name and tooltip. */
  check: string;
  /** Stores a new (trimmed) name; resolves `true` when it was stored. */
  save: (name: string) => Promise<boolean>;
  /** A draft beside the field waits for a save: the ✓ shows and `save` is called with the name as it stands, changed or not. */
  pending?: boolean;
  /** Shown while the field is empty (a field that is always empty at rest, a size to type). */
  placeholder?: string;
  /** The keyboard the field asks for on a touch screen (`numeric`: digits). */
  inputmode?: 'numeric';
  /** Whether a (trimmed) name is another thing's; the field then says so in place and saves nothing. */
  taken?: ((name: string) => boolean) | undefined;
}

/** A section head: the tertiary label above a group of rows. */
export interface MenuHead {
  head: string;
  /** The head is a note, the words of an empty list: it stays with no row after it, and takes no pick. */
  note?: boolean;
  /** The head names a provider: its logo stands before the name (the models of a server). */
  provider?: BrandMark;
  /** How many rows the head's group holds, at the head's end. */
  count?: number;
}

/** What a menu is made of: rows, section heads and `'sep'` — the divider between groups. */
export type MenuEntry = MenuItem | MenuHead | 'sep';

/**
 * How picking behaves: `single` chooses one value and closes; `multi` toggles values and stays
 * open; `action` makes every row an action (the context and overflow menus).
 */
export type MenuMode = 'single' | 'multi' | 'action';

/** The pickable rows of a menu, in order. */
export function itemsOf(entries: readonly MenuEntry[]): MenuItem[] {
  return entries.filter(
    (entry): entry is MenuItem => typeof entry !== 'string' && 'value' in entry,
  );
}

/**
 * The entries a menu draws: a `'sep'` at the start or end is dropped, consecutive ones collapse
 * into one, and a section head that no row follows (the next entry is a divider or the end) goes
 * with its group, so no divider ever sits alone or double. A head marked `note` stays: its words are the list.
 */
export function tidyEntries(entries: readonly MenuEntry[]): MenuEntry[] {
  const out: MenuEntry[] = [];
  entries.forEach((entry, i) => {
    const next = entries[i + 1];
    if (
      typeof entry !== 'string' &&
      'head' in entry &&
      entry.note !== true &&
      (next === undefined || next === 'sep')
    ) {
      return;
    }
    if (entry === 'sep' && (out.length === 0 || out.at(-1) === 'sep')) {
      return;
    }
    out.push(entry);
  });
  while (out.at(-1) === 'sep') {
    out.pop();
  }
  return out;
}

/** The entries as drawn while Shift is `held`: a row with `shifted` reads its other form (its label, keycaps and red), the rest are as they are. */
export function shiftedEntries(entries: readonly MenuEntry[], held: boolean): readonly MenuEntry[] {
  if (!held) {
    return entries;
  }
  return entries.map((entry) => {
    if (typeof entry === 'string' || !('value' in entry) || entry.shifted === undefined) {
      return entry;
    }
    const { shifted, ...rest } = entry;
    // the row's own keycaps go with its own form, whether or not the other form has any
    delete rest.kbd;
    return {
      ...rest,
      label: shifted.label,
      ...(shifted.kbd === undefined ? {} : { kbd: shifted.kbd }),
      danger: shifted.danger,
      ...(shifted.icon === undefined ? {} : { icon: shifted.icon }),
    };
  });
}

/** Whether `item` is an action row in a menu of `mode` (it never shows a check). */
export function isAction(item: MenuItem, mode: MenuMode): boolean {
  return mode === 'action' || item.action === true || item.switch !== undefined;
}

/** Whether picking `item` leaves the menu open. */
export function staysOpen(item: MenuItem): boolean {
  return item.keep === true || item.children !== undefined || item.switch !== undefined;
}

/** What a menu is drawn from: its rows, with each run of `strip` rows gathered into one strip. */
export type MenuBlock = MenuEntry | { buttons: readonly MenuItem[] };

/** The entries as blocks: consecutive `strip` rows become one strip, the rest are as they are. */
export function blocksOf(entries: readonly MenuEntry[]): MenuBlock[] {
  const blocks: MenuBlock[] = [];
  for (const entry of entries) {
    const last = blocks.at(-1);
    if (typeof entry !== 'string' && 'value' in entry && entry.strip === true) {
      if (last !== undefined && typeof last !== 'string' && 'buttons' in last) {
        blocks[blocks.length - 1] = { buttons: [...last.buttons, entry] };
      } else {
        blocks.push({ buttons: [entry] });
      }
    } else {
      blocks.push(entry);
    }
  }
  return blocks;
}

/** The value of the row that steps back out of a folder (`MenuItem.children`). */
export const FOLDER_BACK = 'folder-back';

/** The rows a menu shows with the folder `open` opened: a row stepping back, then the folder's own rows; the entries as they are when none is open. */
export function folderEntries(entries: readonly MenuEntry[], open: string | null): MenuEntry[] {
  const folder = open === null ? undefined : itemsOf(entries).find((item) => item.value === open);
  if (folder?.children === undefined) {
    return [...entries];
  }
  return [
    { value: FOLDER_BACK, label: folder.label, icon: 'chevron-left', action: true, keep: true },
    'sep',
    ...folder.children,
  ];
}

/** Whether `item` has actions of its own that its right click, long press and → ask for (`more`, any form). */
export const hasMore = (item: Pick<MenuItem, 'more'>): boolean =>
  item.more === true || item.more === 'page' || item.more === 'ask';

/** The values of the consecutive `drag` rows of `entries` that `value` stands in (its run), in order; none when it is no such row. */
export function dragRunOf(entries: readonly MenuEntry[], value: string): string[] {
  const runs: string[][] = [];
  let run: string[] | null = null;
  for (const entry of entries) {
    if (typeof entry !== 'string' && 'value' in entry && entry.drag !== undefined) {
      run = run ?? [];
      run.push(entry.value);
      if (run.length === 1) {
        runs.push(run);
      }
    } else {
      run = null;
    }
  }
  return runs.find((one) => one.includes(value)) ?? [];
}

/**
 * `entries` with the rows of the run `order` names standing in that order (the drag's preview): the run keeps its own places, the
 * rows fill them as `order` says; a row `order` does not name keeps its turn after the named ones.
 */
export function reorderedRun(entries: readonly MenuEntry[], order: readonly string[]): MenuEntry[] {
  const at = (entry: MenuEntry): number =>
    typeof entry === 'string' || !('value' in entry) ? -1 : order.indexOf(entry.value);
  const sorted = entries
    .filter((entry) => at(entry) >= 0)
    .toSorted((a, b) => at(a) - at(b))
    .values();
  return entries.map((entry) => (at(entry) >= 0 ? (sorted.next().value ?? entry) : entry));
}

/**
 * The place a drop at `order` is: right before the row that now follows `value`, else right after the one before it; none when the
 * row stands where it started (`was`) or alone.
 */
export function placeOfDrop(
  was: readonly string[],
  order: readonly string[],
  value: string,
): MenuPlace | undefined {
  if (was.join(' ') === order.join(' ')) {
    return undefined;
  }
  const at = order.indexOf(value);
  const next = order[at + 1];
  const previous = order[at - 1];
  if (next !== undefined) {
    return { before: next };
  }
  return previous === undefined ? undefined : { after: previous };
}

/** The most meta columns of a row the menu lines up (counted from the row's right end): the one owner of the number. */
export const META_COLUMNS = 4;

/** The custom property of the menu's panel that holds the width of meta column `column` (1 is the row's last part). */
export const metaColumnProperty = (column: number): string => `--menu-meta-${String(column)}`;

/** Whether the menu lines its meta parts up in columns: some row has more than a single string of meta. */
export const hasMetaColumns = (entries: readonly MenuEntry[]): boolean =>
  itemsOf(entries).some((item) => typeof item.meta !== 'string' && item.meta !== undefined);

/** The right-hand meta of a row as separate parts (empty when it has none). */
export function metaParts(item: MenuItem): readonly string[] {
  if (item.meta === undefined) {
    return [];
  }
  return typeof item.meta === 'string' ? [item.meta] : item.meta;
}

/** Where the highlight goes after the list movement `move` (`listMoveOf`), wrapping at both ends; `current` is -1 when none is focused. */
export function nextIndex(count: number, current: number, move: ListMove): number {
  if (count === 0) {
    return -1;
  }
  switch (move) {
    case 'home':
      return 0;
    case 'end':
      return count - 1;
    case 'down':
      return (current + 1) % count;
    case 'up':
      return current <= 0 ? count - 1 : current - 1;
  }
}

/**
 * Type-ahead: the index of the next label that starts with `typed` (case-insensitive), or -1. A
 * single letter (or the same letter repeated) cycles through the rows starting after `current`;
 * a longer word keeps the current row when it still matches and else searches from the top.
 */
export function typeAhead(labels: readonly string[], current: number, typed: string): number {
  const query = typed.toLowerCase();
  if (query === '' || labels.length === 0) {
    return -1;
  }
  const cycling = query.replaceAll(query[0] ?? '', '') === '';
  const wanted = cycling ? (query[0] ?? '') : query;
  const from = cycling ? current + 1 : Math.max(current, 0);
  for (let step = 0; step < labels.length; step += 1) {
    const index = (from + step) % labels.length;
    if ((labels[index] ?? '').toLowerCase().startsWith(wanted)) {
      return index;
    }
  }
  return -1;
}

/** How long typed letters keep building one type-ahead word. */
const TYPE_AHEAD_MS = 700;

/**
 * The word a list is being searched with: a function that takes each typed character with the time it came and answers the word so far
 * (a character within `TYPE_AHEAD_MS` of the last one joins it; later it starts a new word). Each list keeps its own.
 */
export function typedWord(): (key: string, now: number) => string {
  let typed = '';
  let typedAt = 0;
  return (key, now) => {
    typed = now - typedAt < TYPE_AHEAD_MS ? typed + key : key;
    typedAt = now;
    return typed;
  };
}
