import { w } from '../i18n/index.ts';

const tabTitle = (id: 'general' | 'gallery' | 'preview' | 'mask'): string =>
  w().web.shared.lib.shortcuts.tabs[id];

/** The groups of the shortcuts sheet, in the order it draws them. */
const GROUP_IDS = [
  'generate',
  'gallery',
  'frame',
  'preview',
  'mask',
  'queue',
  'memory',
  'window',
  // the standard keys of a control and the browser's own keys of a text field: rows for the keycaps a control or the field's menu draws; no tab lists them
  'control',
] as const;

/** A group of the sheet. */
export type ShortcutGroup = (typeof GROUP_IDS)[number];

/** The groups of the shortcuts sheet, in the order it draws them; a title is read from the tree when asked. */
export const SHORTCUT_GROUPS = GROUP_IDS.map((id) => ({
  id,
  get title(): string {
    return w().web.shared.lib.shortcuts.groups[id];
  },
}));

/** A tab of the keys window: the groups it draws and, when it lists only the keys of some scopes, the handlers that make a key stand in it. */
export interface ShortcutTab {
  id: string;
  title: string;
  groups: readonly ShortcutGroup[];
  handlers?: readonly ShortcutHandler[];
}

/**
 * The tabs of the keys window, one per place where keys mean something: anywhere, the gallery with a selection, the open viewer. The frame
 * actions are keys of both of the last two, and a key stands only in the tabs whose `handlers` read it (`shortcutsOfTab`): «На початок»
 * is the gallery's, not the viewer's. A tab with no `handlers` lists every row of its groups.
 */
export const SHORTCUT_TABS: readonly ShortcutTab[] = [
  {
    id: 'general',
    get title() {
      return tabTitle('general');
    },
    groups: ['generate', 'window', 'queue', 'memory'],
  },
  {
    id: 'gallery',
    get title() {
      return tabTitle('gallery');
    },
    groups: ['gallery', 'frame'],
    handlers: ['gallery', 'pending', 'project-item', 'local'],
  },
  {
    id: 'preview',
    get title() {
      return tabTitle('preview');
    },
    groups: ['preview', 'frame'],
    handlers: ['preview', 'compare'],
  },
  // the viewer's area mode («Правити ділянку»): its keys apply while the user paints
  {
    id: 'mask',
    get title() {
      return tabTitle('mask');
    },
    groups: ['mask'],
    handlers: ['mask'],
  },
];

/**
 * Who reads a chord. `local` keys are handled by the component that holds the focus (the count cell, the
 * queue list) and are checked in its own test; every other owner is a pure function the shortcuts test
 * runs against the list (`testing/shortcut-audit.ts`). `window-zoom` is read by the desktop shell, not by the page: the list
 * only shows it (the shell keeps the same chords in `apps/shell/src/zoom.ts`).
 */
export type ShortcutHandler =
  | 'app'
  | 'act'
  | 'panel'
  | 'gallery'
  | 'pending'
  | 'preview'
  | 'compare'
  | 'mask'
  | 'queue'
  | 'memory'
  | 'settings'
  | 'shell'
  | 'window-zoom'
  | 'sheet'
  | 'count'
  | 'chip'
  | 'project-item'
  | 'queue-list'
  | 'queue-row'
  | 'act-row'
  | 'history'
  | 'downloads'
  | 'memory-list'
  | 'slider'
  | 'local';
