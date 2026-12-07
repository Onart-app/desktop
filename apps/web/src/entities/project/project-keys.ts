import { isSpace, listMoveOf, shortcutPressed } from '../../shared/lib/index.ts';

import type { KeyPress, ListMove } from '../../shared/lib/index.ts';

/** What a key on a focused project row asks for. */
export type ProjectKey = 'rename' | 'trash' | 'purge';

/** The ids of the shortcut rows a project row reads, and what each asks for. */
const PROJECT_KEYS: Readonly<Record<string, ProjectKey>> = {
  'gallery.rename-project': 'rename',
  'gallery.trash-project': 'trash',
  'gallery.delete-project': 'purge',
};

/**
 * The key a press on a project row stands for (skill `add-shortcut`): F2 renames, Del sends the project to the trash,
 * Shift+Del deletes it for good (after the question). A held key does not repeat an act.
 */
export function projectKey(event: KeyPress & { repeat?: boolean }): ProjectKey | null {
  if (event.repeat === true) {
    return null;
  }
  const id = shortcutPressed(event, 'project-item');
  return id === null ? null : (PROJECT_KEYS[id] ?? null);
}

/** The keys that move focus between project rows by themselves: Tab, the list's arrows and its ends. */
const FOCUS_KEYS: ReadonlySet<string> = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'Home', 'End']);

/** The physical code of a letter key (`KeyA`…`KeyZ`, and the Ukrainian letters share them): a letter that jumps to a project moves the focus. */
const LETTER_CODE = /^Key[A-Z]$/;

/** What a key on the project list asks of the cursor: a step (`ArrowUp`, `ArrowDown`, `Home`, `End`) or a letter to search by. */
export type ListKey = { kind: 'move'; move: ListMove } | { kind: 'letter'; letter: string };

/**
 * The list key a press on a project row stands for: the arrows and Home / End walk the rows, a typed character jumps to the project
 * whose name starts with it (what is typed in quick succession builds one word). Nothing with Ctrl, Alt or Cmd, and no space.
 */
export function projectListKey(event: KeyPress & { key: string }): ListKey | null {
  const move = listMoveOf(event);
  if (move !== null) {
    return event.shiftKey || event.ctrlKey || event.altKey || event.metaKey
      ? null
      : { kind: 'move', move };
  }
  const typed = event.key.length === 1 && !isSpace(event);
  return typed && !event.ctrlKey && !event.altKey && !event.metaKey
    ? { kind: 'letter', letter: event.key }
    : null;
}

/**
 * Whether the keyboard itself brought the focus to a project row. Chromium reports `:focus-visible` true at the
 * keydown of any key, so a row focused by a click, or by a menu's close returning the focus by script, cannot be told by it;
 * this flag is set only by the keyup of a focus-moving key (it lands on the newly focused row) and cleared on `focusout`,
 * so a pointer press and a scripted focus never set it. Del and Shift+Del belong to the project only while it is set.
 */
export function keyboardFocusFlag(): {
  /** The row's `keyup`. */
  keyup: (event: Pick<KeyboardEvent, 'code'>) => void;
  /** The row's `focusout`. */
  focusout: () => void;
  /** Whether the keyboard brought the focus here. */
  active: () => boolean;
} {
  let brought = false;
  return {
    keyup: (event) => {
      if (FOCUS_KEYS.has(event.code) || LETTER_CODE.test(event.code)) {
        brought = true;
      }
    },
    focusout: () => {
      brought = false;
    },
    active: () => brought,
  };
}
