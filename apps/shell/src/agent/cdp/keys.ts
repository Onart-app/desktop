/**
 * Key chords for `Input.dispatchKeyEvent`: `"Ctrl+="`, `"Shift+Tab"`, `"Enter"` become
 * the `key`, `code`, virtual key code, modifier mask and text the protocol wants. Pure; the table
 * covers what the SPA's shortcuts use (letters, digits, arrows, F-keys, the zoom chords' `=` and `-`).
 */

/** Modifier bits of the protocol: Alt 1, Ctrl 2, Meta 4, Shift 8. */
const MODIFIER_BITS: Readonly<Record<string, number>> = {
  alt: 1,
  ctrl: 2,
  control: 2,
  meta: 4,
  cmd: 4,
  win: 4,
  shift: 8,
};

/** One key as the protocol describes it. */
export interface KeySpec {
  readonly key: string;
  readonly code: string;
  readonly windowsVirtualKeyCode: number;
  readonly modifiers: number;
  /** The character the key types; undefined when Ctrl, Alt or Meta is held or the key is not printable. */
  readonly text: string | undefined;
}

interface KeyRow {
  readonly code: string;
  readonly vk: number;
  readonly text?: string;
  /** The `key` the protocol gets when it is not the code's own name (`Equal` types `=`). */
  readonly key?: string;
}

const NAMED: Readonly<Record<string, KeyRow>> = {
  enter: { code: 'Enter', vk: 13, text: '\r' },
  tab: { code: 'Tab', vk: 9 },
  escape: { code: 'Escape', vk: 27 },
  esc: { code: 'Escape', vk: 27 },
  backspace: { code: 'Backspace', vk: 8 },
  delete: { code: 'Delete', vk: 46 },
  space: { code: 'Space', vk: 32, text: ' ', key: ' ' },
  arrowleft: { code: 'ArrowLeft', vk: 37 },
  arrowup: { code: 'ArrowUp', vk: 38 },
  arrowright: { code: 'ArrowRight', vk: 39 },
  arrowdown: { code: 'ArrowDown', vk: 40 },
  home: { code: 'Home', vk: 36 },
  end: { code: 'End', vk: 35 },
  pageup: { code: 'PageUp', vk: 33 },
  pagedown: { code: 'PageDown', vk: 34 },
  contextmenu: { code: 'ContextMenu', vk: 93 },
  // punctuation by its code name, for chords that are easier to write in words (`Ctrl+Equal`, `Ctrl+Backslash`)
  equal: { code: 'Equal', vk: 187, text: '=', key: '=' },
  minus: { code: 'Minus', vk: 189, text: '-', key: '-' },
  slash: { code: 'Slash', vk: 191, text: '/', key: '/' },
  backslash: { code: 'Backslash', vk: 220, text: '\\', key: '\\' },
};

const PUNCTUATION: Readonly<Record<string, KeyRow>> = {
  '=': { code: 'Equal', vk: 187 },
  '+': { code: 'Equal', vk: 187 },
  '-': { code: 'Minus', vk: 189 },
  ',': { code: 'Comma', vk: 188 },
  '.': { code: 'Period', vk: 190 },
  '/': { code: 'Slash', vk: 191 },
  '?': { code: 'Slash', vk: 191 },
  ';': { code: 'Semicolon', vk: 186 },
  "'": { code: 'Quote', vk: 222 },
  '[': { code: 'BracketLeft', vk: 219 },
  ']': { code: 'BracketRight', vk: 221 },
  '\\': { code: 'Backslash', vk: 220 },
  '`': { code: 'Backquote', vk: 192 },
};

/** The modifier at the start of `rest` when a key still follows it (`"Ctrl+="`, but not `"Ctrl+"`), lower-cased. */
const modifierHead = (rest: string): string | undefined => {
  const cut = rest.indexOf('+');
  const head = rest.slice(0, cut).toLowerCase();
  return cut > 0 && rest.length > cut + 1 && head in MODIFIER_BITS ? head : undefined;
};

/** Splits `"Ctrl+Shift+K"` into modifier names and the key; the key may be `+` itself (`"Ctrl++"`). */
const splitChord = (chord: string): { mods: readonly string[]; key: string } => {
  const mods: string[] = [];
  let rest = chord;
  for (let head = modifierHead(rest); head !== undefined; head = modifierHead(rest)) {
    mods.push(head);
    rest = rest.slice(head.length + 1);
  }
  return { mods, key: rest };
};

/** A key found in a table: its row, the name the protocol gets as `key`, and whether it is a letter. */
interface Found {
  readonly row: KeyRow;
  readonly name: string;
  readonly letter?: boolean;
}

const namedKey = (key: string): Found | undefined => {
  const row = NAMED[key.toLowerCase()];
  return row === undefined ? undefined : { row, name: row.key ?? row.code };
};

const functionKey = (key: string): Found | undefined => {
  const digits = /^f([1-9]|1[0-2])$/.exec(key.toLowerCase())?.[1];
  return digits === undefined
    ? undefined
    : { row: { code: `F${digits}`, vk: 111 + Number(digits) }, name: `F${digits}` };
};

const letterKey = (key: string): Found | undefined =>
  /^[a-z]$/i.test(key)
    ? {
        row: { code: `Key${key.toUpperCase()}`, vk: key.toUpperCase().charCodeAt(0) },
        name: key,
        letter: true,
      }
    : undefined;

const digitKey = (key: string): Found | undefined =>
  /^[0-9]$/.test(key)
    ? { row: { code: `Digit${key}`, vk: key.charCodeAt(0), text: key }, name: key }
    : undefined;

const punctuationKey = (key: string): Found | undefined => {
  const row = PUNCTUATION[key];
  return row === undefined ? undefined : { row: { ...row, text: key }, name: key };
};

const FINDERS: readonly ((key: string) => Found | undefined)[] = [
  namedKey,
  functionKey,
  letterKey,
  digitKey,
  punctuationKey,
];

const rowOf = (key: string): Found | undefined => {
  for (const find of FINDERS) {
    const found = find(key);
    if (found !== undefined) return found;
  }
  return undefined;
};

/** The keys that are typed with Shift held: the second symbol of their physical key. */
const SHIFTED = new Set(['+', '?']);

/** The modifier mask of the chord's modifiers; a shifted symbol (`+`, `?`) is typed with Shift. */
const maskOf = (mods: readonly string[], key: string): number =>
  mods.reduce((mask, name) => mask | (MODIFIER_BITS[name] ?? 0), SHIFTED.has(key) ? 8 : 0);

/** The `key` name: a letter is spelled in the case Shift gives it, any other key keeps its own name. */
const nameOf = (found: Found, key: string, modifiers: number): string => {
  if (found.letter !== true) return found.name;
  return (modifiers & 8) === 0 ? key.toLowerCase() : key.toUpperCase();
};

/** The character a key types: none under Ctrl, Alt or Meta; a letter in the case Shift gives it. */
const typedText = (found: Found, name: string, modifiers: number): string | undefined => {
  if ((modifiers & 7) !== 0) return undefined;
  return found.letter === true ? name : found.row.text;
};

/** The key a chord stands for, or why it is unknown. */
export const parseChord = (chord: string): KeySpec | { readonly error: string } => {
  const { mods, key } = splitChord(chord.trim());
  const found = rowOf(key);
  if (found === undefined) return { error: `unknown key "${key}" in "${chord}"` };
  const modifiers = maskOf(mods, key);
  const name = nameOf(found, key, modifiers);
  return {
    key: name,
    code: found.row.code,
    windowsVirtualKeyCode: found.row.vk,
    modifiers,
    text: typedText(found, name, modifiers),
  };
};

/** The modifier mask of a list of names (`["Ctrl", "Shift"]`), or the name that is not a modifier. */
export const modifierMask = (names: readonly string[]): number | { readonly error: string } => {
  let mask = 0;
  for (const name of names) {
    const bit = MODIFIER_BITS[name.toLowerCase()];
    if (bit === undefined) return { error: `unknown modifier "${name}"` };
    mask |= bit;
  }
  return mask;
};
