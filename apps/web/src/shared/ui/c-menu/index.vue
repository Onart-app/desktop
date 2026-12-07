<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useSlots, watch } from 'vue';

import {
  arrowOf,
  focusBack,
  isEnter,
  isEscape,
  isSpace,
  isTab,
  listMoveOf,
  MENU_EDGE,
  noteKeyUsed,
  restoreFocus,
  shortcutOf,
  useShiftHeld,
} from '../../lib/index.ts';
import CDivider from '../c-divider/index.vue';
import CProviderLogo from '../c-provider-logo/index.vue';
import { useFloatingLayer } from '../floating-layer.ts';
import CMenuRow from './c-menu-row/index.vue';
import CMenuSlider from './c-menu-slider/index.vue';
import CMenuStrip from './c-menu-strip/index.vue';
import { useMenuDrag } from './use-menu-drag.ts';
import {
  blocksOf,
  FOLDER_BACK,
  folderEntries,
  hasMetaColumns,
  hasMore,
  isAction,
  itemsOf,
  META_COLUMNS,
  metaColumnProperty,
  nextIndex,
  shiftedEntries,
  staysOpen,
  tidyEntries,
  typeAhead,
  typedWord,
} from './menu-model.ts';

import type { PressPoint } from '../../lib/index.ts';
import type { MenuEntry, MenuItem, MenuMode, MenuPick } from './menu-model.ts';

/** A point on the screen: where a context menu opens. */
interface MenuPoint {
  x: number;
  y: number;
  /** The vertical band the menu keeps clear of, above or below it (the floating bar the point is a button of); none: the point itself. */
  clear?: { top: number; bottom: number } | undefined;
}

/** What a menu hangs from: an element (a cell, a button) or a point (a right-click). */
type MenuAnchor = HTMLElement | MenuPoint;

/**
 * `<c-menu v-model:open v-model="value" :anchor :entries mode="single" />` — the one shared menu
 * and list: 32 px rows of [check slot · label · right meta · keycaps] (where choice rows carry icons there is no check: the icon stands in the slot and the chosen row is filled), section
 * heads in the tertiary tone, groups split by a divider; a row for an act that never applies is not passed in, one that applies but cannot act now stands `disabled` with its reason (`meta`,
 * the whole line as `hint` and `words`, the way out as a `trail`). It floats under its anchor and flips above when there is no room; on the
 * phone it is a bottom sheet with a scrim and 44 px rows. `single` picks one value and closes,
 * `multi` toggles values and stays open, `action` makes every row an action (context and
 * overflow menus; an action emits `action`). Keyboard: ↑ ↓ Home End move, Enter / Space pick,
 * letters jump (type-ahead), Esc and Tab close. A press outside closes it; focus returns to the
 * anchor (a context menu, which has a point, gives it back to what had it, else to the gallery's tile) except after an outside press. It opens on the chosen row (a phone sheet or a touch open lights none: the panel takes focus). A window resize (the phone's
 * URL bar, Electron) re-places it and closes it only when the width crosses the phone breakpoint.
 * A row with `drag` (a workspace) is taken by the mouse and put elsewhere among the consecutive rows that have it: the rows glide apart, Esc and a right click put them back, a drop calls its `drag` with the place. A row with a `trail` button has a second act: → focuses the button, ← goes back to the row. `inline` draws the list in place with no floating (the showcase), always open. `fit` makes it at least as wide as its anchor and lets it grow past it up to a maximum, wrapping only a longer label (a choice inside a dialog).
 * A list that is a library (the bookmark's saved prompts) uses the row fields of `MenuItem`: `keep` leaves the
 * menu open on a pick (the owner swaps `entries`, then `focusRow` / `focusInitial` put the focus back); `more` adds a
 * trailing «⋯» (hover or focus; always on the phone) and makes a right click, a long press and the → key on the row
 * emit `ask` / `rowkey` (F2, Del and ← too, never while a name is typed); `editing` draws the row as a `c-name-field`
 * (`rename`, `rename-end`; Enter or ✓ renames, Esc and a click away keep the name; the menu stays open through Esc); `hint` is
 * the row's `c-tooltip` (never the native `title`). A row with `children` is a folder the menu opens by itself (← or Esc step out; `enterFolder` opens one by script). `step-back` is a view of the owner's own one level deep: Esc emits `back` instead of closing the menu (Tab and an outside press still close it). `keep` is a selector of controls of the owner that act without closing the menu (the undo button of a toast). A menu with a row whose `meta` is an array lines its parts up: after each draw it measures the widest part of each column (counted from the row's right end) and the widest keycap box and sets `--menu-meta-<column>` and `--menu-kbd` on its panel, so the parts, the hairlines and the keycaps stand at one x down the list. A `page` slot is drawn under the entries (an own profile's page: buttons and sliders under a back row that holds the name field): while it shows, Tab and Shift+Tab cycle through the rows' fields and the page's controls and never leave the menu, the menu places itself again whenever it shows or leaves a page or a folder (their widths differ), and Esc inside the page steps back as on a row (`step-back`); the page's controls keep every other key. A `head` slot is drawn above the entries with a divider under it (a filter well of the owner): Tab and Shift+Tab cycle as with a page, ↓ goes from it to the first row, Esc closes the menu and the control keeps its other keys. A row with `shifted` reads as its other form while Shift is held (the SPA's one Shift, `useShiftHeld`: also when it was down before the menu opened) and `action` carries `{ shift }`.
 */
const props = withDefaults(
  defineProps<{
    entries: readonly MenuEntry[];
    anchor?: MenuAnchor | null;
    mode?: MenuMode;
    /** Which anchor edge the menu lines up with. */
    align?: 'start' | 'end';
    /** The least width of a desktop menu: it grows to its longest row and never takes its anchor's width (a `fit` menu is never narrower than its anchor). */
    minWidth?: number;
    /** Draw the list in place, open, without floating. */
    inline?: boolean;
    /** A deeper list is shown: Esc emits `back` (the owner steps up one level) and closes the menu only at the top. */
    stepBack?: boolean;
    /** A selector for controls outside the menu whose press is no outside press (a toast's «Скасувати»). */
    keep?: string | undefined;
    /** At least as wide as its anchor, growing past it up to a maximum: a long label wraps in its row instead of widening the menu (a choice inside a dialog, whose width the menu must not pass). */
    fit?: boolean;
    /** It was opened by a finger (a long press): no row takes focus, so none reads as already chosen. */
    byTouch?: boolean;
  }>(),
  {
    anchor: null,
    mode: 'single',
    align: 'start',
    minWidth: 240,
    inline: false,
    stepBack: false,
    keep: undefined,
    fit: false,
    byTouch: false,
  },
);

const open = defineModel<boolean>('open', { default: false });
/** The chosen value (`single`), the chosen values (`multi`), or nothing. */
const model = defineModel<string | readonly string[] | null>({ default: null });
const emit = defineEmits<{
  /** An action row was picked; `pick.shift` is whether Shift was held (a row with `shifted` is then its other act). */
  action: [value: string, pick: MenuPick];
  /** A `more` row asked for its own actions: the right click, the long press or the «⋯» (`byTouch`: a finger). */
  ask: [value: string, point: PressPoint, byTouch: boolean];
  /** A key of a row with actions of its own, pressed with that row focused: the row's shortcut id (`generate.chip-rename`, `generate.chip-remove`) or the arrow (`left`, `right`). */
  rowkey: [key: string, value: string];
  /** The `editing` row's name was typed and confirmed. */
  rename: [value: string, name: string];
  /** The `editing` row's name field ended (confirmed, Esc, or a click away). */
  'rename-end': [value: string];
  /** Esc in a `step-back` list: go up one level. */
  back: [];
  /** A slider row (`MenuItem.slider`) changed to `value`; the menu stays open. */
  slide: [id: string, value: number];
}>();

const typed = typedWord();
const slots = useSlots();

const shown = computed(() => props.inline || open.value);
/** The value of the folder row that is open (`MenuItem.children`), or null at the top. */
const folder = ref<string | null>(null);
/** A folder is open and the owner's entries still hold it (an owner that swaps its entries for a view of its own leaves the folder shut until it swaps back). */
const inFolder = computed(
  () =>
    folder.value !== null &&
    itemsOf(props.entries).some(
      (item) => item.value === folder.value && item.children !== undefined,
    ),
);
/** The entries the menu works on now: the owner's, or the open folder's rows behind a row that steps back. */
const levelEntries = computed(() => folderEntries(props.entries, folder.value));
/** Whether Shift is held (the one Shift of the SPA): a row with `shifted` reads and acts as its other form, also when Shift was down before the menu opened. */
const shift = useShiftHeld();
/** What had focus when the menu opened: a context menu has no anchor element, so Esc gives focus back here. */
let opener: Element | null = null;
watch(
  shown,
  (isShown) => {
    if (isShown && !props.inline) {
      opener = document.activeElement;
    }
    if (!isShown) {
      folder.value = null;
    }
  },
  { flush: 'sync' },
);
const { panel, scrim, sheet, ready, x, y, width, maxHeight, place } = useFloatingLayer({
  shown,
  inline: () => props.inline,
  anchorBox: () => (props.anchor === null ? null : boxOf(props.anchor)),
  anchorElement: () => (props.anchor instanceof HTMLElement ? props.anchor : null),
  align: () => props.align,
  margin: MENU_EDGE,
  topEdge: () => {
    // the CSS owns the bar's height (`--menu-top-edge`): a menu stands under the top bar, never over it
    const edge = Number.parseFloat(
      panel.value === null ? '' : getComputedStyle(panel.value).getPropertyValue('--menu-top-edge'),
    );
    return Number.isFinite(edge) ? edge : MENU_EDGE;
  },
  keep: () => props.keep,
  // a menu is as wide as its longest row (the CSS grows it past the least width); only a `fit` menu, a choice inside a dialog, is never narrower than its anchor
  widthFor: (box) => (props.fit ? Math.max(props.minWidth, box.right - box.left) : props.minWidth),
  close: () => {
    close(false);
  },
  opened: () => {
    if (props.byTouch || sheet.value) {
      panel.value?.focus({ preventScroll: true });
      // no row takes focus here, so nothing else brings the chosen one into a long list's view
      panel.value?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest' });
    } else {
      focusInitial();
    }
  },
});
// a row with `drag` can be taken by the mouse and put elsewhere in its run: the drawn rows are the drag's preview while it is on
const dragging = useMenuDrag({
  panel: () => panel.value,
  entries: () => levelEntries.value,
  list: () => props.entries,
});
const drawn = computed(() =>
  blocksOf(tidyEntries(shiftedEntries(dragging.entries.value, shift.value))),
);
/** A choice row carries an icon (a workspace with its mark, a view): the menu then has no check column, each row's icon stands in the one slot and the chosen row is filled. */
const iconColumn = computed(() =>
  itemsOf(levelEntries.value).some(
    (item) =>
      !isAction(item, props.mode) && (item.icon !== undefined || item.provider !== undefined),
  ),
);
/** How many logos the widest stack of a row has (1 where no row has one): every row's icon slot is as wide as that stack, so the labels stay level. */
const stackWidth = computed(() =>
  itemsOf(levelEntries.value).reduce(
    (most, item) => Math.max(most, item.providers?.length ?? 1),
    1,
  ),
);
/** The menu lines its meta parts up in columns: some row has an array meta. */
const metaColumns = computed(() => hasMetaColumns(levelEntries.value));
/** Some row of a column-lined menu has keycaps: the rows without keep their box empty. */
const kbdSlot = computed(
  () => metaColumns.value && itemsOf(levelEntries.value).some((item) => item.kbd !== undefined),
);
const selected = computed<readonly string[]>(() => {
  if (model.value === null) {
    return [];
  }
  return typeof model.value === 'string' ? [model.value] : model.value;
});

function boxOf(anchor: MenuAnchor): { left: number; top: number; right: number; bottom: number } {
  if (anchor instanceof HTMLElement) {
    return anchor.getBoundingClientRect();
  }
  const { top, bottom } = anchor.clear ?? { top: anchor.y, bottom: anchor.y };
  return { left: anchor.x, top, right: anchor.x, bottom };
}

/** The custom properties of the lined-up columns: the keycaps' box and one per meta column. */
const COLUMN_PROPERTIES = [
  '--menu-kbd',
  ...Array.from({ length: META_COLUMNS }, (_, i) => metaColumnProperty(i + 1)),
];

/**
 * Measures the boxes of the meta parts and of the keycaps at their own width (the previous widths cleared first) and sets the widest
 * of each column on the panel. A phone's sheet hides the keycaps, so their width is nothing there.
 */
function alignColumns(): void {
  const element = panel.value;
  if (element === null) {
    return;
  }
  for (const name of COLUMN_PROPERTIES) {
    element.style.removeProperty(name);
  }
  if (!metaColumns.value) {
    return;
  }
  const widest = new Map<string, number>();
  for (const box of element.querySelectorAll<HTMLElement>('[data-meta-col], [data-menu-kbd]')) {
    const name =
      box.dataset.metaCol === undefined
        ? '--menu-kbd'
        : metaColumnProperty(Number(box.dataset.metaCol));
    widest.set(name, Math.max(widest.get(name) ?? 0, Math.ceil(box.getBoundingClientRect().width)));
  }
  for (const [name, width] of widest) {
    if (width > 0) {
      element.style.setProperty(name, `${String(width)}px`);
    }
  }
}

// the page and the list (a folder and the top) are of different widths: the menu places itself again as it does when it opens, so a wide one
// never runs past the window's edge
watch(
  [() => props.stepBack, folder],
  () => {
    if (shown.value && !props.inline && !sheet.value) {
      void place();
    }
  },
  { flush: 'post' },
);

// rows that come or go while the menu is open (a list that loads after it opened; their count, not their words, so a list that ticks keeps its scroll) change its height: it hangs from its anchor by the
// height it was placed with, so it is placed again, or a menu that opened above a bar would grow down over it
watch(
  () => levelEntries.value.length,
  () => {
    if (shown.value && !props.inline && !sheet.value) {
      void place();
    }
  },
  { flush: 'post' },
);

// after each draw (open, entries change, the sheet's switch): the panel is in the document, its parts at their own widths
watch([shown, drawn, sheet, metaColumns], alignColumns, { flush: 'post' });
// the showcase and a menu drawn in place are open from the start
onMounted(alignColumns);

function rows(): HTMLElement[] {
  return panel.value === null
    ? []
    : [...panel.value.querySelectorAll<HTMLElement>('[data-menu-row]')];
}

function close(giveFocus: boolean): void {
  open.value = false;
  if (!giveFocus) {
    return;
  }
  if (props.anchor instanceof HTMLElement) {
    focusBack(props.anchor);
  } else {
    restoreFocus(opener);
  }
}

/** Whether the pick carries Shift: only on a row that has another form (`shifted`, looked up in the given entries: the drawn row has shed it), so a plain row never asks about it. */
function asksPurge(item: MenuItem): boolean {
  return (
    shift.value &&
    itemsOf(levelEntries.value).some((row) => row.value === item.value && row.shifted !== undefined)
  );
}

/** Opens the folder `value` (or the top, null) and puts the focus on its first row, or on the row it was opened from. */
function enterFolder(value: string | null): void {
  const from = folder.value;
  folder.value = value;
  void nextTick(() => {
    if (value === null && from !== null) {
      focusRow(from);
    } else {
      focusInitial();
    }
  });
}

function onPick(item: MenuItem): void {
  if (item.disabled === true) {
    return;
  }
  if (item.value === FOLDER_BACK) {
    enterFolder(null);
    return;
  }
  if (item.children !== undefined) {
    enterFolder(item.value);
    return;
  }
  if (isAction(item, props.mode)) {
    emit('action', item.value, { shift: asksPurge(item) });
    if (!staysOpen(item)) {
      close(true);
    }
  } else if (props.mode === 'multi') {
    model.value = selected.value.includes(item.value)
      ? selected.value.filter((chosen) => chosen !== item.value)
      : [...selected.value, item.value];
  } else {
    model.value = item.value;
    close(true);
  }
}

/** A row's `trail` button was pressed: it is an action of its own, whatever the menu's mode, and the menu closes after it unless the trail keeps it open. */
function onTrail(item: MenuItem): void {
  if (item.trail !== undefined) {
    emit('action', item.trail.value, { shift: asksPurge(item) });
    if (item.trail.keep !== true) {
      close(true);
    }
  }
}

/** Focuses the chosen row, else the first one that can act (a disabled first row is read, not landed on). */
function focusInitial(): void {
  const all = rows();
  const chosen =
    all.find((row) => row.getAttribute('aria-checked') === 'true') ??
    all.find((row) => row.getAttribute('aria-disabled') !== 'true');
  (chosen ?? all[0])?.focus();
}

/** Focuses the row with this value (after the owner swapped the entries); the first usable row when it is gone. */
function focusRow(value: string): void {
  const row = rows().find((one) => one.dataset.menuValue === value);
  if (row === undefined) {
    focusInitial();
  } else {
    row.focus();
  }
}

/** Focuses the name field of the row with this value (`MenuItem.field`) and selects its name. */
function focusField(value: string): void {
  rows()
    .find((one) => one.dataset.menuValue === value)
    ?.querySelector<HTMLElement>('.c-name-field input')
    ?.focus();
}

/** Whether a plain Enter or Space pressed a row that is a div (a row with actions of its own): it clicks it, as a button would. */
function pressDivRow(event: KeyboardEvent, current: number): boolean {
  const active = document.activeElement;
  if ((!isEnter(event) && !isSpace(event)) || !(active instanceof HTMLDivElement)) {
    return false;
  }
  if (current < 0) {
    return false;
  }
  event.preventDefault();
  active.click();
  return true;
}

/**
 * F2, Del, → and ← on the focused row go to the owner (`rowkey`): ← from any row (the way back out of a deeper list), the
 * others from rows with actions of their own. The key is named by the table (the `chip` rows) or the arrow. Returns whether the key was taken.
 */
function handRowKey(event: KeyboardEvent): boolean {
  const arrow = arrowOf(event);
  const key = arrow === 'left' || arrow === 'right' ? arrow : shortcutOf(event, 'chip');
  if (key === null || event.ctrlKey || event.altKey || event.shiftKey) {
    return false;
  }
  const value = (document.activeElement as HTMLElement | null)?.dataset.menuValue;
  const row = itemsOf(levelEntries.value).find((one) => one.value === value);
  if (value === undefined || (key !== 'left' && (row === undefined || !hasMore(row)))) {
    return false;
  }
  event.preventDefault();
  if (key !== 'left' && key !== 'right') {
    noteKeyUsed(key);
  }
  emit('rowkey', key, value);
  return true;
}

/**
 * → on a row with a `trail` button focuses the button (Enter or Space then presses it, as on any button); ← on the button goes back to its
 * row. The keyboard's way to a row's second act. Returns whether the key was taken.
 */
function moveToTrail(event: KeyboardEvent): boolean {
  const arrow = arrowOf(event);
  const active = document.activeElement;
  if (
    (arrow !== 'left' && arrow !== 'right') ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    !(active instanceof HTMLElement)
  ) {
    return false;
  }
  let target: HTMLElement | null = null;
  if (arrow === 'right' && active.matches('[data-menu-row]')) {
    target = active.querySelector<HTMLElement>('[data-menu-trail]');
  } else if (arrow === 'left' && active.matches('[data-menu-trail]')) {
    target = active.closest<HTMLElement>('[data-menu-row]');
  }
  if (target === null) {
    return false;
  }
  event.preventDefault();
  target.focus();
  return true;
}

/**
 * ← → along the strip at the menu's top, ← out of an open folder and → into a folder row. Returns whether the key was taken.
 */
function moveAlongStrip(event: KeyboardEvent): boolean {
  const arrow = arrowOf(event);
  const active = document.activeElement;
  if ((arrow !== 'left' && arrow !== 'right') || !(active instanceof HTMLElement)) {
    return false;
  }
  if (event.ctrlKey || event.altKey || event.shiftKey) {
    return false;
  }
  const strip = active.closest('.c-menu__strip');
  if (strip !== null) {
    const buttons = [...strip.querySelectorAll<HTMLElement>('[data-menu-row]')];
    const to = nextIndex(
      buttons.length,
      buttons.indexOf(active),
      arrow === 'right' ? 'down' : 'up',
    );
    event.preventDefault();
    buttons[to]?.focus();
    return true;
  }
  const row = itemsOf(levelEntries.value).find((one) => one.value === active.dataset.menuValue);
  if (arrow === 'right' && row?.children !== undefined) {
    event.preventDefault();
    enterFolder(row.value);
    return true;
  }
  if (arrow === 'left' && inFolder.value) {
    event.preventDefault();
    enterFolder(null);
    return true;
  }
  return false;
}

/** A letter jumps to the next row whose label starts with what was typed. */
function jumpByLetter(event: KeyboardEvent, all: HTMLElement[], current: number): boolean {
  if (event.key.length !== 1 || isSpace(event) || event.ctrlKey || event.altKey) {
    return false;
  }
  const labels = itemsOf(levelEntries.value).map((item) => item.label);
  all[typeAhead(labels, current, typed(event.key, performance.now()))]?.focus();
  return true;
}

/**
 * The stops Tab visits while the `page` slot shows, in the order they stand: the menu's rows (a row with a name field gives its stops to the field and its ✓),
 * then the page's own tab stops. A disabled control (a stepper's − at its end) keeps its tab index but takes no focus, so it is left out: the
 * focus would stay where it was and Tab would stick.
 */
function pageStops(): HTMLElement[] {
  const inside = panel.value?.querySelectorAll<HTMLElement>('*') ?? [];
  return [...inside].filter(
    (one) =>
      // a row that holds a name field is no stop of its own: the field and its ✓ inside it are
      (one.matches('[data-menu-row]') && one.querySelector('.c-name-field') === null) ||
      (one.tabIndex >= 0 &&
        !one.matches(':disabled') &&
        one.closest('[aria-hidden="true"]') === null),
  );
}

/** Tab and Shift+Tab with a page showing: to the next stop, round the ends, so the focus never leaves the menu. Returns whether the key was taken. */
function tabAround(event: KeyboardEvent): boolean {
  if (!isTab(event) || (slots.page === undefined && slots.head === undefined)) {
    return false;
  }
  event.preventDefault();
  const stops = pageStops();
  const at = stops.indexOf(document.activeElement as HTMLElement);
  const to = at < 0 ? (event.shiftKey ? stops.length - 1 : 0) : at + (event.shiftKey ? -1 : 1);
  stops[(to + stops.length) % stops.length]?.focus();
  return true;
}

/** Esc from a control of the page: a step back (the owner's `back`), else the menu closes. */
function escapeFromPage(event: KeyboardEvent): void {
  if (isEscape(event)) {
    event.preventDefault();
    if (props.stepBack) {
      emit('back');
    } else {
      close(true);
    }
  }
}

/** ↑ ↓ Home End move the highlight; Esc and Tab close (focus back to the opener). Returns whether the key was taken. */
function moveOrClose(event: KeyboardEvent, all: HTMLElement[], current: number): boolean {
  const move = listMoveOf(event);
  if (move !== null) {
    event.preventDefault();
    all[nextIndex(all.length, current, move)]?.focus();
    return true;
  }
  if (isEscape(event) && inFolder.value) {
    event.preventDefault();
    enterFolder(null);
    return true;
  }
  if (isEscape(event) && props.stepBack) {
    event.preventDefault();
    emit('back');
    return true;
  }
  if (isEscape(event) || isTab(event)) {
    event.preventDefault();
    close(true);
    return true;
  }
  return false;
}

function onKeydown(event: KeyboardEvent): void {
  if (tabAround(event)) {
    event.stopPropagation();
    return;
  }
  // a name being typed in an `editing` row keeps its keys
  if (event.target instanceof HTMLInputElement) {
    return;
  }
  // a key a row has taken (a slider row's ← → Home End) is not the menu's too
  if (event.defaultPrevented) {
    event.stopPropagation();
    return;
  }
  const inHead = (document.activeElement as HTMLElement | null)?.closest('.c-menu__top') != null;
  if (inHead && listMoveOf(event) === 'down') {
    // ↓ from the head's control goes to the first row; the control keeps its other keys
    event.preventDefault();
    rows()[0]?.focus();
    event.stopPropagation();
    return;
  }
  if (inHead || (document.activeElement as HTMLElement | null)?.closest('.c-menu__page') != null) {
    escapeFromPage(event);
    event.stopPropagation();
    return;
  }
  const all = rows();
  // the focus on a row's end button counts as the row's own place for ↑ ↓
  const active = document.activeElement as HTMLElement | null;
  const place =
    active?.matches('[data-menu-trail]') === true ? active.closest('[data-menu-row]') : active;
  const current = all.indexOf(place as HTMLElement);
  if (
    pressDivRow(event, current) ||
    moveToTrail(event) ||
    moveAlongStrip(event) ||
    moveOrClose(event, all, current) ||
    handRowKey(event) ||
    jumpByLetter(event, all, current)
  ) {
    event.stopPropagation();
  }
}

defineExpose({ focusInitial, focusRow, focusField, enterFolder });
</script>

<template>
  <teleport to="body" :disabled="inline">
    <div v-if="shown && sheet" ref="scrim" class="c-menu__scrim" @click="close(false)" />
    <div
      v-if="shown"
      ref="panel"
      class="c-menu"
      :class="{
        'c-menu_sheet': sheet,
        'c-menu_ready': ready || inline,
        'c-menu_inline': inline,
        'c-menu_fit': fit,
      }"
      role="menu"
      tabindex="-1"
      :style="{
        '--menu-x': x + 'px',
        '--menu-y': y + 'px',
        '--menu-w': width + 'px',
        '--menu-max-h': maxHeight > 0 ? maxHeight + 'px' : 'none',
        '--menu-stack': stackWidth,
      }"
      @keydown="onKeydown"
      @scroll.passive="dragging.recheck"
    >
      <div v-if="$slots.head" class="c-menu__top"><slot name="head" /></div>
      <c-divider v-if="$slots.head" class="c-menu__sep" />
      <template
        v-for="(entry, i) in drawn"
        :key="typeof entry !== 'string' && 'value' in entry ? entry.value : i"
      >
        <c-divider v-if="entry === 'sep'" class="c-menu__sep" />
        <div
          v-else-if="'head' in entry"
          class="c-menu__head"
          :class="{ 'c-menu__head_provider': entry.provider !== undefined }"
        >
          <c-provider-logo
            v-if="entry.provider !== undefined"
            :provider="entry.provider"
            :tip="false"
          />
          <span class="c-menu__head-text">{{ entry.head }}</span>
          <span v-if="entry.count !== undefined" class="c-menu__head-count">{{ entry.count }}</span>
        </div>
        <c-menu-strip
          v-else-if="'buttons' in entry"
          :items="entry.buttons"
          :sheet="sheet"
          @pick="onPick"
        />
        <c-menu-slider
          v-else-if="entry.slider !== undefined"
          :item="entry"
          :spec="entry.slider"
          @slide="(value) => emit('slide', entry.value, value)"
        />
        <c-menu-row
          v-else
          :item="entry"
          :mode="mode"
          :selected="selected"
          :sheet="sheet"
          :icon-column="iconColumn"
          :kbd-slot="kbdSlot"
          :dragged="entry.value === dragging.dragged.value"
          @pick="onPick(entry)"
          @press="(event) => dragging.press(entry.value, event)"
          @ask="(point, byTouch) => emit('ask', entry.value, point, byTouch)"
          @rename="(name) => emit('rename', entry.value, name)"
          @rename-end="emit('rename-end', entry.value)"
          @trail="onTrail(entry)"
        />
      </template>
      <div v-if="$slots.page" class="c-menu__page"><slot name="page" /></div>
    </div>
  </teleport>
</template>

<style lang="sass" scoped>
// A floating layer: it owns its position, which the script passes in as --menu-x / --menu-y /
// --menu-w / --menu-max-h. Hidden until measured and placed, so it never flashes at the corner.
// As wide as its longest row, never narrower than --menu-w (its least width or its anchor's): a label
// is cut only where the screen ends (the user asked: «в контекстном меню не может обрезаться контент»).
.c-menu
  +menu-surface
  position: fixed
  z-index: z(menu)
  app-region: no-drag
  -webkit-app-region: no-drag
  left: var(--menu-x)
  top: var(--menu-y)
  display: flex
  flex-direction: column
  width: max-content
  min-width: var(--menu-w)
  max-width: 100%
  max-height: var(--menu-max-h)
  padding: space(1)
  overflow: auto
  +custom-scroll
  visibility: hidden
  // the square of a row's own end button, the inset of an icon in it, and how far that square ends from the row's inner edge: the end icon stands as
  // far from the menu's right edge as the leading icon (the row's own padding) does from the left. The page's blocks end at the same line
  --menu-square: #{size(menu-row)}
  --menu-bleed: calc((var(--menu-square) - #{size(icon)}) / 2)
  --menu-end-inset: calc(#{space(3)} - var(--menu-bleed))
  // how many logos a stack in an icon slot has at most (`--menu-stack`, set by the script): the slot is as wide as it
  --menu-stack: 1
  // the distance the placement keeps to the window's top: the top bar's height, which no menu covers
  --menu-top-edge: #{size(topbar)}

  &:focus
    outline: none

.c-menu_ready
  visibility: visible
  +animate(c-menu-in)

// a choice in a dialog: at least as wide as its anchor, growing past the dialog to fit its longest label up to `menu-fit-max-w` (the placement
// keeps it inside the window); only a label longer than that wraps in its row (never cut)
.c-menu_fit
  width: max-content
  min-width: var(--menu-w)
  max-width: size(menu-fit-max-w)

.c-menu_fit :deep(.c-menu__item)
  height: auto
  min-height: size(menu-row)
  padding-block: space(1)
  white-space: normal

.c-menu_fit :deep(.c-menu__label)
  overflow: visible
  text-overflow: clip
  white-space: normal
  overflow-wrap: anywhere

// the showcase draws the list in place, not floating
.c-menu_inline
  position: static
  width: max-content
  min-width: size(menu-min-w)
  max-height: none

// the phone's bottom sheet: full width at the bottom, 44 px rows, a scrim behind
.c-menu_sheet
  +sheet
  min-width: 0
  --menu-square: #{size(menu-row-sheet)}

// on the menu's own layer, before its sheet in the document: above whatever page layer the menu opened over (the phone's projects
// drawer stands on the same layer), so a press outside the sheet lands on the backdrop and closes it, and reaches nothing under it
.c-menu__scrim
  +sheet-scrim
  z-index: z(menu)
  app-region: no-drag
  -webkit-app-region: no-drag

// the owner's page under the rows: its blocks bring their own rows and hairlines
.c-menu__page
  flex: none

// the owner's control above the rows (a filter well), a divider under it
.c-menu__top
  flex: none

// a tall menu scrolls (max-height) instead of squeezing its rows below 32 px (one row, one height)
.c-menu__sep
  flex: none
  margin: space(3) 0

// a section head sits above the labels, not above the check slot
.c-menu__head
  flex: none
  padding: space(2) space(3) space(1) space(10)
  +text(hint)

// a provider's head: its logo where the rows' icons stand, the name, the count at the end
.c-menu__head_provider
  display: flex
  align-items: center
  gap: space(3)
  padding-left: space(3)

.c-menu__head-text
  flex: 1 1 auto
  min-width: 0

.c-menu__head-count
  flex: none
</style>
