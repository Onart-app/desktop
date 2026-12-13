import { w } from '../i18n/index.ts';
import { ref } from 'vue';

import { SHORTCUT_TABS } from './shortcut-tabs.ts';
import { noteKeyUsed } from './used-keys.ts';

import type { ShortcutGroup, ShortcutHandler } from './shortcut-tabs.ts';

declare const KEYCAPS: unique symbol;

/**
 * Keycaps in `c-kbd` syntax that came out of the shortcuts table (`shortcutKeys`, `platformKeys`, `keyTable`): the type of every `kbd` prop, so a
 * keycap typed by hand fails the type check. A key a surface needs gets a row in `SHORTCUTS` (skill add-shortcut) and is read by its id.
 */
export type Keycaps = string & { readonly [KEYCAPS]: true };

/** Brands a string the table produced; the one place that does it. */
const keycaps = (text: string): Keycaps => text as Keycaps;

/** No keycap at all: what a hint reads where its key is off or has none. */
export const NO_KEYS: Keycaps = keycaps('');

/** One row of the shortcuts sheet, and the source of every keycap in the menus and tooltips. */
export interface Shortcut {
  /** `<group>.<name>`; menus and tooltips look their keycaps up by it (`shortcutKeys`). */
  id: string;
  group: ShortcutGroup;
  /** What the key does, as the sheet words it (read from the tree each time, in the window's language). */
  label: string;
  /** The keycaps in `c-kbd` syntax (`Ctrl+Shift+S`, `← / →`). */
  keys: string;
  /**
   * The physical chords each handler reads, as `[Ctrl+][Shift+][Alt+]<KeyboardEvent.code>` (`Ctrl+KeyS`),
   * so every keyboard layout works. A chord can be broader than the keycaps (the numpad's Del on a chip).
   */
  chords: Readonly<Partial<Record<ShortcutHandler, readonly string[]>>>;
  /**
   * Characters a handler reads as well (`event.key`), for a layout where the chord types another character: the
   * sheet's «?» is Shift+Slash on the US layout and Shift+7 on the Ukrainian one. Matched after the chords.
   */
  chars?: Readonly<Partial<Record<ShortcutHandler, readonly string[]>>>;
  /**
   * A pointer gesture with a modifier, not a key: no handler reads a chord (every handler it names lists none; that only places the row on
   * that handler's tab), and the code that acts on it calls the row's helper below (`togglesSelection`, `keepsCropRatio`…), never a modifier.
   */
  gesture?: true;
}

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] as const;
const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const LIST_KEYS = ['ArrowUp', 'ArrowDown', 'Home', 'End'] as const;
/**
 * The chords of `preview.zoom` that zoom in (`+`); `ZOOM_OUT` the ones that zoom out. The Ctrl chords are the window's own zoom
 * (`window.zoom-*`), heard before the page, so the preview does not read them.
 */
const ZOOM_IN: readonly string[] = ['Equal', 'Shift+Equal', 'NumpadAdd'];
const ZOOM_OUT: readonly string[] = ['Minus', 'NumpadSubtract'];

/** The keycaps and the chords of a row; `section` adds its id and group, and the tree gives its label. */
type Row = readonly [keys: string, chords: Shortcut['chords'], chars?: Shortcut['chars']];

/** The words a keycap holds besides key names, written in a row as `$space`, `$click`: the tree says them in the window's language. */
const KEY_WORD = /\$(space|click|wheel|drag)/g;

const keyWords = () => w().web.shared.lib.shortcuts.keyWords;
/** The keycaps of a row in the window's language: its `$` words read from the tree (`Shift+$click` → `Shift+клік`). */
const keycapsIn = (keys: string): string =>
  keys.replace(KEY_WORD, (_, word: keyof ReturnType<typeof keyWords>) => keyWords()[word]);

/** The row `id` of the sheet: its label and keycaps are read from the tree when asked (so a switch of language follows); a row whose handlers all list no chord is a `gesture`. */
function makeRow(id: string, group: ShortcutGroup, [keys, chords, chars]: Row): Shortcut {
  const lists = Object.values(chords);
  return {
    id,
    group,
    get label() {
      return w().web.shared.lib.shortcuts.labels[group]?.[id.slice(group.length + 1)] ?? id;
    },
    get keys() {
      return keycapsIn(keys);
    },
    chords,
    ...(chars === undefined ? {} : { chars }),
    ...(lists.length > 0 && lists.every((list) => list.length === 0)
      ? { gesture: true as const }
      : {}),
  };
}

/** The rows of one group of the sheet, in the order given; a key of `rows` is the name after the group in the id. */
const section = (group: ShortcutGroup, rows: Readonly<Record<string, Row>>): Shortcut[] =>
  Object.entries(rows).map(([name, row]) => makeRow(`${group}.${name}`, group, row));

/**
 * The chords of a row that no handler reads from a key: the pointer gesture or the held key it lists. Each handler named only places the row on
 * that handler's tab of the keys window.
 */
const pointer = (...handlers: readonly ShortcutHandler[]): Shortcut['chords'] =>
  Object.fromEntries(handlers.map((handler) => [handler, [] as readonly string[]]));

/** The physical chord of a keycap (`Ctrl+Shift+S` → `Ctrl+Shift+KeyS`, `2` → `Digit2`, `Del` → `Delete`). */
const chordOf = (keys: string): string =>
  keys.replace(/[^+]+$/, (key) => {
    if (key === 'Del') {
      return 'Delete';
    }
    return /^\d$/.test(key) ? `Digit${key}` : `Key${key}`;
  });

/** A frame action's row: its keycaps and the chords when they differ from «the gallery and the preview run it on one key». */
type FrameRow = readonly [keys: string, extra?: { chords: Shortcut['chords'] }];

/** The frame actions that the gallery and the preview both run on one key, in the order of the sheet. */
const FRAME_ROWS: Readonly<Record<string, FrameRow>> = {
  ref: ['R'],
  prompt: ['T'],
  params: ['A'],
  describe: ['I'],
  edit: ['E'],
  // «Правити ділянку»: the viewer's area mode, the sibling of «Правити»; the mode's own keys are the `mask` group
  inpaint: ['Shift+E'],
  comment: ['C'],
  variants: ['V'],
  detail: ['D'],
  upscale: ['2'],
  cutout: ['B'],
  // Ctrl+D copies the chosen frames; both handlers take the key even with nothing chosen, so the browser's bookmark dialog never opens
  duplicate: ['Ctrl+D'],
  save: ['Ctrl+Shift+S'],
  reveal: ['Shift+Alt+R'],
  // Ctrl+C copies the picture, Ctrl+Shift+C the prompt; the seed has a menu row and no key
  'copy-image': ['Ctrl+C'],
  'copy-prompt': ['Ctrl+Shift+C'],
  // the user's vote: P likes, as it once starred; O, its neighbour on the keyboard, dislikes. Each is a toggle
  like: ['P'],
  dislike: ['O'],
  // «Обране»: the user's star on a frame, apart from the vote; F, a toggle like the votes
  favorite: ['F'],
  trash: ['Del'],
  // Shift+Del deletes for good after the question, from a live frame too (in the trash Del does it). A pending tile's Shift+Del is the whole turn, a different handler
  purge: ['Shift+Del'],
  // Shift held while «У кошик» is pressed (a menu row, a button of the bar, the viewer's) makes it the same delete: a held key (`useShiftHeld`), no chord
  'purge-click': ['Shift+$click', { chords: pointer('gallery', 'preview') }],
  // in the trash view (and on a trashed frame in the preview) Del deletes for good and U puts the frame back; elsewhere U does nothing
  restore: ['U'],
  // «Перемістити…» opens the dialog where frames go (workspace, project), from the gallery and from the open preview
  move: ['M', { chords: { gallery: ['KeyM'], preview: ['KeyM'] } }],
  // the frame's request keeps only it: the others of the request go to the trash under one undo (the grouped gallery's key; the preview has none)
  'keep-only': ['K', { chords: { gallery: ['KeyK'] } }],
  // the project's own order: the frames go first or last in the gallery; the gallery's keys, the preview has no order
  'to-start': ['Ctrl+]', { chords: { gallery: ['Ctrl+BracketRight'] } }],
  'to-end': ['Ctrl+[', { chords: { gallery: ['Ctrl+BracketLeft'] } }],
};

const frameRows = (): Shortcut[] =>
  Object.entries(FRAME_ROWS).map(([name, [keys, extra]]) =>
    makeRow(`frame.${name}`, 'frame', [
      keys,
      extra?.chords ?? { gallery: [chordOf(keys)], preview: [chordOf(keys)] },
    ]),
  );

/**
 * Every keyboard shortcut of the studio («Часті дії»): the one list the shortcuts
 * sheet draws and the frame menu, the tooltips and the buttons take their keycaps from. A handler chord
 * missing here, or a row here that its handler does not read, fails `app/shortcuts.test.ts`. A gesture of the pointer with a
 * modifier (Ctrl+click, the wheel, Shift in a slider) is a row too, flagged `gesture`, and the code that acts on it reads the modifier
 * through the row's helper in `gesture-keys.ts` (the lint refuses `ctrlKey`, `shiftKey`, `altKey` and `metaKey` anywhere else).
 */
export const SHORTCUTS: readonly Shortcut[] = [
  ...section('generate', {
    run: ['Ctrl+Enter', { panel: ['Ctrl+Enter', 'Ctrl+NumpadEnter'] }],
    profile: ['Alt+1…9', { panel: DIGITS.map((n) => `Alt+Digit${String(n)}`) }],
    // on the settings page there is no prompt to save, but the browser's «Save page» still stays shut
    'save-prompt': ['Ctrl+S', { panel: ['Ctrl+KeyS'], settings: ['Ctrl+KeyS'] }],
    correct: ['Ctrl+K', { panel: ['Ctrl+KeyK'] }],
    // after T or E sent the focus to the prompt, Esc in the panel brings it back to the frame
    'back-to-frame': ['Esc', { panel: ['Escape'] }],
    count: ['↑ / ↓', { count: ['ArrowUp', 'ArrowDown'] }],
  }),
  ...section('gallery', {
    open: ['$space / Enter', { gallery: ['Space', 'Enter'] }],
    move: ['← / → / ↑ / ↓', { gallery: ARROWS }],
    edge: ['Home / End', { gallery: ['Home', 'End'] }],
    extend: ['Shift+← / → / ↑ / ↓', { gallery: ARROWS.map((code) => `Shift+${code}`) }],
    'select-all': ['Ctrl+A', { gallery: ['Ctrl+KeyA'] }],
    // two gestures of the pointer on a tile, not keys: the tile reads them off the press (`togglesSelection`, `extendsSelection`)
    'select-toggle': ['Ctrl+$click', pointer('gallery')],
    'select-range': ['Shift+$click', pointer('gallery')],
    clear: ['Esc', { gallery: ['Escape'] }],
    // the search field of the gallery's head; like Ctrl+P it works in a text field too, and keeps the browser's own find shut
    search: ['Ctrl+F', { gallery: ['Ctrl+KeyF'] }],
    // the focused row of the projects panel reads it (`entities/project`); its test checks the key
    'rename-project': ['F2', { 'project-item': ['F2'] }],
    // Del sends the focused project to the trash with «Скасувати», Shift+Del deletes it for good after the question
    'trash-project': ['Del', { 'project-item': ['Delete'] }],
    'delete-project': ['Shift+Del', { 'project-item': ['Shift+Delete'] }],
    // the toolbar's − and + buttons carry these keycaps in their tooltips
    'rows-less': ['−', { gallery: ['Minus', 'NumpadSubtract'] }],
    'rows-more': ['+', { gallery: ['Equal', 'NumpadAdd'] }],
    // the browser's `paste` event, read by the gallery widget (`widgets/c-gallery`); its test checks the key
    paste: ['Ctrl+V', { local: ['Ctrl+KeyV'] }],
    // Shift held while the pointer is on a tile shows its hint's whole prompt (`useTileHover`): a held key, no chord of a handler
    'whole-prompt': ['Shift', pointer('gallery')],
  }),
  ...frameRows(),
  ...section('preview', {
    step: ['← / →', { preview: ['ArrowLeft', 'ArrowRight'] }],
    // in a comparison the same arrows are the border's: its own handler (`compare`) reads them before the step row
    border: ['← / →', { compare: ['ArrowLeft', 'ArrowRight'] }],
    'fine-step': ['Shift+← / →', { compare: ['Shift+ArrowLeft', 'Shift+ArrowRight'] }],
    // in a comparison 1 and 2 end it: they show the frame A or B alone, with no act
    'side-a': ['1', { compare: ['Digit1'] }],
    'side-b': ['2', { compare: ['Digit2'] }],
    // outside a comparison the same chords move the card's main along its history; the comparison's `compare` reads them first
    'version-step': ['Shift+← / →', { preview: ['Shift+ArrowLeft', 'Shift+ArrowRight'] }],
    // a gesture of the pointer, not a key: the history pane reads it off the press (`comparesVersion`), so it lists no chord
    'version-compare': ['Ctrl+$click', pointer('preview')],
    zoom: ['+ / −', { preview: [...ZOOM_IN, ...ZOOM_OUT] }],
    // the wheel over the picture (`zoomsByWheel`, `scrollsSideways`): gestures of the pointer, no chord
    'wheel-zoom': ['Ctrl+$wheel', pointer('preview')],
    'wheel-sideways': ['Shift+$wheel', pointer('preview')],
    // the crop tool's picture under its frame (`scalesByWheel`)
    'wheel-scale': ['Alt+$wheel', pointer('preview')],
    // the crop's frame while it is dragged (`keepsCropRatio`), and the comment's field (`savesComment`, which a field keeps for itself)
    'crop-ratio': ['Shift+$drag', pointer('preview')],
    'comment-save': ['Ctrl+Enter', pointer('preview')],
    fit: ['Shift+1', { preview: ['Shift+Digit1'] }],
    actual: ['Shift+0', { preview: ['Shift+Digit0'] }],
    'full-area': ['$space', { preview: ['Space'] }],
    close: ['Esc', { preview: ['Escape'] }],
  }),
  // the area mode of the viewer: while it is on these are read before the preview's own keys (`widgets/c-preview/mask-keys.ts`); the frame
  // keys, the arrows and the chevrons rest, and + − Shift+1 Shift+0 still zoom. A stroke is a row of the action history: Ctrl+Z and Ctrl+Y are `act`'s
  ...section('mask', {
    brush: ['B', { mask: ['KeyB'] }],
    eraser: ['E', { mask: ['KeyE'] }],
    // H is the action history's list key everywhere else; inside the viewer's dialog that list ignores keys, so the mode reads it first
    hand: ['H', { mask: ['KeyH'] }],
    smaller: ['[', { mask: ['BracketLeft'] }],
    bigger: [']', { mask: ['BracketRight'] }],
    // two gestures of the pointer, not keys: the layer reads them off the press (`sizesBrush`, `drawsLine`), so they list no chord
    size: ['Ctrl+$drag', pointer('mask')],
    line: ['Shift+$click', pointer('mask')],
    // a held key, no chord of a handler: the area mode reads it as a state (`useAltHeld`, `toolInForce`) while the key is down
    invert: ['Alt', pointer('mask')],
    // held, the hand is in force for as long as the key or the wheel's button is down (`useToolInForce`, `handHold`)
    pan: ['$space / $wheel', pointer('mask')],
    done: ['Enter', { mask: ['Enter'] }],
    leave: ['Esc', { mask: ['Escape'] }],
  }),
  ...section('queue', {
    toggle: ['Q', { queue: ['KeyQ'], local: ['KeyQ'] }],
    'open-field': ['Alt+Q', { queue: ['Alt+KeyQ'] }],
    pause: ['Shift+Q', { queue: ['Shift+KeyQ'], local: ['Shift+KeyQ'] }],
    clear: ['Shift+Del', { local: ['Shift+Delete'] }],
    list: ['↑ / ↓ / Home / End', { 'queue-list': LIST_KEYS }],
    'cancel-row': ['Del', { 'queue-row': ['Delete'] }],
    'cancel-job': ['Del', { pending: ['Delete'] }],
    'cancel-turn': ['Shift+Del', { pending: ['Shift+Delete'] }],
  }),
  ...section('memory', {
    toggle: ['G', { memory: ['KeyG'], local: ['KeyG'] }],
    'open-field': ['Alt+G', { memory: ['Alt+KeyG'] }],
    list: ['↑ / ↓ / Home / End', { 'memory-list': LIST_KEYS }],
    act: ['Enter', { local: ['Enter'] }],
    'unload-all': ['Shift+L', { local: ['Shift+KeyL'] }],
    // Shift held while a memory ring's card is open lists every process, and the wheel with it scrolls the table down (`listsEveryProcess`): a held key, no chord
    'all-processes': ['Shift', pointer('memory')],
  }),
  ...section('generate', {
    'slider-reset': ['Backspace', { slider: ['Backspace', 'Delete'] }],
    // Shift makes the arrows, the wheel and the drag of a slider ten times coarser (`stepsCoarsely`)
    'slider-coarse': ['Shift+↑ / ↓ / $wheel', pointer('slider')],
    'chip-rename': ['F2', { chip: ['F2'] }],
    // the numpad's Del (`NumpadDecimal`) and Shift+Del removed a chip before the table; they still do
    'chip-remove': ['Del', { chip: ['Delete', 'NumpadDecimal', 'Shift+Delete'] }],
  }),
  ...section('window', {
    panels: ['Ctrl+\\', { shell: ['Ctrl+Backslash'] }, { shell: ['\\'] }],
    zones: ['F6 / Shift+F6', { shell: ['F6', 'Shift+F6'] }],
    // opens the menu of the workspace's projects (`pages/p-studio`): two letters of a name and Enter
    'find-project': ['Ctrl+P', { shell: ['Ctrl+KeyP'] }],
    settings: ['Ctrl+,', { settings: ['Ctrl+Comma'] }],
    'settings-close': ['Esc', { settings: ['Escape'] }],
    // the app window has no menu to carry them; `app/reload-keys.ts` reads them
    reload: ['Ctrl+R / F5', { app: ['Ctrl+KeyR', 'F5'] }],
    // the desktop shell hears these itself (the window has no menu to carry them) and zooms the whole window; no handler of the page reads them
    'zoom-in': ['Ctrl+=', { 'window-zoom': ['Ctrl+Equal', 'Ctrl+Shift+Equal', 'Ctrl+NumpadAdd'] }],
    'zoom-out': [
      'Ctrl+−',
      { 'window-zoom': ['Ctrl+Minus', 'Ctrl+Shift+Minus', 'Ctrl+NumpadSubtract'] },
    ],
    'zoom-reset': ['Ctrl+0', { 'window-zoom': ['Ctrl+Digit0', 'Ctrl+Numpad0'] }],
    sheet: ['?', { sheet: ['Shift+Slash'] }, { sheet: ['?'] }],
    // the action history: `app/act-keys.ts` reads them outside a text field; a field keeps its own Ctrl+Z / Ctrl+Y
    'act-undo': ['Ctrl+Z', { act: ['Ctrl+KeyZ'] }],
    'act-redo': ['Ctrl+Shift+Z / Ctrl+Y', { act: ['Ctrl+Shift+KeyZ', 'Ctrl+KeyY'] }],
    // the history's list opens and closes as the queue's and the memory's do (`c-history-status` reads it)
    history: ['H', { history: ['KeyH'] }],
    // the downloads list opens and closes the same way (`c-downloads-status` reads it)
    downloads: ['J', { downloads: ['KeyJ'] }],
    // the focused row of the history's list presses its button (`c-history-popover`): back to and including that row; its test checks the key
    'act-row': ['Enter', { 'act-row': ['Enter'] }],
  }),
  // the keys a control or a text field answers by itself (`control-keys.ts`, the browser): their keycaps are drawn on the control's button or the field's menu;
  // no handler of the table reads them, so no tab lists them
  ...section('control', {
    confirm: ['Enter', {}],
    back: ['Esc', {}],
    cut: ['Ctrl+X', {}],
    copy: ['Ctrl+C', {}],
    paste: ['Ctrl+V', {}],
    'select-all': ['Ctrl+A', {}],
  }),
];

const BY_ID: ReadonlyMap<string, Shortcut> = new Map(SHORTCUTS.map((row) => [row.id, row]));

/** Whether a key of one letter or digit with no modifier acts (the setting `keys.singleLetter`, on until the settings say otherwise). */
const singleLetterOn = ref(true);

/** Sets the «Клавіші однією літерою» switch: the app's root follows the setting with it. */
export function setSingleLetterKeys(on: boolean): void {
  singleLetterOn.value = on;
}

/** Whether a row's key is one letter or one digit with no modifier (`R`, `2`; never `Shift+E`, `Del`, `?`, `[`). */
const isSingleKey = (row: Shortcut): boolean => /^[A-Z0-9]$/.test(row.keys);

/** Whether the row `id` is off: a one-letter key while the switch says they do nothing. The one predicate the handlers and every display read. */
function isOff(id: string | undefined): boolean {
  const row = id === undefined ? undefined : BY_ID.get(id);
  return row !== undefined && !singleLetterOn.value && isSingleKey(row);
}

/** Whether this page runs on an Apple platform, where Cmd is the chord key and the key that deletes is Backspace. */
const APPLE: boolean =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * The platform table of the keys: `keys` as the platform names them, Ctrl as Cmd, Alt as Option and Del as Backspace on an Apple platform
 * (`apple`, default this page's). The list spells every row in the PC's words; every surface that draws a key goes through here.
 */
export function platformKeys(keys: string, apple: boolean = APPLE): Keycaps {
  return keycaps(
    apple
      ? keys
          .replace(/\bCtrl\b/g, 'Cmd')
          .replace(/\bAlt\b/g, 'Option')
          .replace(/\bDel\b/g, 'Backspace')
      : keys,
  );
}

/** Whether a key event is the Alt (Option) key itself: the held key of `mask.invert`, whose lone press the window's menu would take. */
export function isAltKey(event: Pick<KeyboardEvent, 'code'>): boolean {
  return event.code === 'AltLeft' || event.code === 'AltRight';
}

/** The code the list reads for a press: the key that deletes is `Delete` on a PC and `Backspace` on an Apple keyboard, one row either way. */
function codeOf(code: string, apple: boolean): string {
  return apple && code === 'Backspace' ? 'Delete' : code;
}

/**
 * The keycaps of the shortcut `id` (`frame.save` → `Ctrl+Shift+S`), for a menu row, a tooltip or a button, in the platform's words;
 * empty while the key is off (`keys.singleLetter`), which every display draws as no keycap. Read it where it is drawn (a computed, a
 * template): it follows the switch.
 */
export function shortcutKeys(id: string): Keycaps {
  const row = BY_ID.get(id);
  if (row === undefined) {
    throw new Error(`no shortcut ${id}`);
  }
  return isOff(id) ? NO_KEYS : platformKeys(row.keys);
}

/** The alternatives a row lists, one by one (`+ / −` → `+`, `−`): the keycaps of two buttons that share a row. */
export function splitKeys(keys: Keycaps): Keycaps[] {
  return keys.split(' / ').map(keycaps);
}

/** The first of the alternatives a row lists (`Ctrl+Shift+Z / Ctrl+Y` → `Ctrl+Shift+Z`): a hint with room for one. */
export function firstKeys(keys: Keycaps): Keycaps {
  return splitKeys(keys)[0] ?? keys;
}

/** The keycaps of several rows as one hint (`← / →`), the keys that are off left out. */
export function joinKeys(...keys: readonly Keycaps[]): Keycaps {
  return keycaps(keys.filter((one) => one !== '').join(' / '));
}

/**
 * The keycaps of the profile menu's row `index` (0 is the first): `Alt+1` … `Alt+9`, the digits `generate.profile` lists; none for the tenth row
 * and after.
 */
export function profileKeys(index: number): Keycaps | undefined {
  return index < DIGITS.length ? platformKeys(`Alt+${String(index + 1)}`) : undefined;
}

/**
 * A table of keycaps by name (`{ like: 'frame.like' }`), each read through `shortcutKeys` every time it is used, so a table kept in a
 * constant still follows the one-letter switch when its parts are drawn inside a computed or a template.
 */
export function keyTable<T extends Readonly<Record<string, string>>>(
  ids: T,
): { readonly [K in keyof T]: Keycaps } {
  const table = {} as { [K in keyof T]: Keycaps };
  for (const [name, id] of Object.entries(ids)) {
    Object.defineProperty(table, name, { get: () => shortcutKeys(id), enumerable: true });
  }
  return table;
}

/**
 * Every chord `handler` reads, each with the id of the shortcut it belongs to: what a handler builds its key table
 * from, so a chord is written once, here.
 */
function chordsOf(handler: ShortcutHandler): readonly (readonly [id: string, chord: string])[] {
  return SHORTCUTS.flatMap((row) =>
    (row.chords[handler] ?? []).map((chord) => [row.id, chord] as const),
  );
}

/**
 * The parts of a keydown that pick a shortcut: the physical key, the modifiers and, where a row names characters, the
 * character the press types (`key`; a part the caller does not have is left out).
 */
export type KeyPress = Pick<
  KeyboardEvent,
  'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'
> & {
  key?: string;
  /** A held key repeating: it never counts as a new press of a shortcut. */
  repeat?: boolean;
};

/**
 * A keydown in the list's chord spelling, `[Ctrl+][Shift+][Alt+]<code>` (`Ctrl+Shift+KeyS`). Cmd counts as Ctrl, so a
 * Mac's Cmd+S reads as the list's Ctrl+S, and an Apple keyboard's Backspace as the list's Del; the key is the physical `code`,
 * so every layout reads the same chord.
 */
export function chordOfEvent(event: KeyPress, apple: boolean = APPLE): string {
  const ctrl = event.ctrlKey || event.metaKey ? 'Ctrl+' : '';
  const shift = event.shiftKey ? 'Shift+' : '';
  const alt = event.altKey ? 'Alt+' : '';
  return `${ctrl}${shift}${alt}${codeOf(event.code, apple)}`;
}

/** The chords and characters one handler reads, each mapped to the id of its row. */
interface HandlerIndex {
  readonly chords: ReadonlyMap<string, string>;
  readonly chars: ReadonlyMap<string, string>;
}

/** One index per handler, built on first use from `chordsOf` and `chars`. */
const INDEXES = new Map<ShortcutHandler, HandlerIndex>();

/** The index of `handler`: its chords, and its characters, each to the row that lists it. */
function indexOf(handler: ShortcutHandler): HandlerIndex {
  const built = INDEXES.get(handler);
  if (built !== undefined) {
    return built;
  }
  const chars = SHORTCUTS.flatMap((row) =>
    (row.chars?.[handler] ?? []).map((char) => [char, row.id] as const),
  );
  const index: HandlerIndex = {
    chords: new Map(chordsOf(handler).map(([id, chord]) => [chord, id])),
    chars: new Map(chars),
  };
  INDEXES.set(handler, index);
  return index;
}

/**
 * The id of the row that `handler` reads for this press (`frame.save`), or null when no row of the list gives it
 * the press. The chord is matched first (by the physical key, so every layout works). Then the character the press
 * types («?» of `sheet`) counts only with Ctrl, Cmd and Alt up: Shift is the character's own. Modifiers are exact in
 * the chord: a stray Shift or Alt does not match.
 */
export function shortcutOf(event: KeyPress, handler: ShortcutHandler): string | null {
  const index = indexOf(handler);
  const typed = event.ctrlKey || event.metaKey || event.altKey ? undefined : event.key;
  const char = typed === undefined ? undefined : index.chars.get(typed);
  const id = index.chords.get(chordOfEvent(event)) ?? char ?? null;
  return isOff(id ?? undefined) ? null : id;
}

/**
 * `shortcutOf` for the handler that acts on the press: the same id, and the press is noted for the keys window (`noteKeyUsed`; a held
 * key's repeat is not a new press). A probe that only asks whether a key is somebody's calls `shortcutOf`, which notes nothing.
 */
export function shortcutPressed(event: KeyPress, handler: ShortcutHandler): string | null {
  const id = shortcutOf(event, handler);
  notePressed(event, id);
  return id;
}

/**
 * Notes the row `id` as used for a press that acted: the branch of a key function that returns its action calls it, so a row its
 * conditions refused is never marked (a held key's repeat is not a new press; no id notes nothing).
 */
export function notePressed(event: KeyPress, id: string | null): void {
  if (id !== null && event.repeat !== true) {
    noteKeyUsed(id);
  }
}

/** Whether a press of `preview.zoom` zooms in (`+`), not out (`−`): the chords `ZOOM_IN` lists. */
export function zoomsIn(event: KeyPress): boolean {
  return ZOOM_IN.includes(chordOfEvent(event));
}

/** The sheet's rows of one group, in list order. */
function shortcutsOf(group: ShortcutGroup): readonly Shortcut[] {
  return SHORTCUTS.filter((row) => row.group === group && !isOff(row.id));
}

/** The rows of `group` that the tab `tabId` lists: those one of its handlers reads (every row of the group on a tab with no handlers). */
export function shortcutsOfTab(tabId: string, group: ShortcutGroup): readonly Shortcut[] {
  const handlers = SHORTCUT_TABS.find((one) => one.id === tabId)?.handlers;
  return shortcutsOf(group).filter(
    (row) =>
      handlers === undefined || handlers.some((handler) => row.chords[handler] !== undefined),
  );
}
