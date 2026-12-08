import { isRecord } from '@onart/contracts';

/**
 * How the settings file treats one top-level section of `config.json`:
 * - `settings`: carried; its `local` keys (this PC's own: a folder, a port) never, its `secrets` only when the export is asked for
 *   the keys. On import the section replaces this PC's, which keeps its `local` keys and every secret the file does not carry.
 * - `secret`: the whole section is keys; carried only when asked for, and on import a key it carries replaces this PC's one.
 * - `pc`: this PC's own (its folders, network, door, hardware); never carried, never replaced, with the reason.
 */
export type SectionCarry =
  | {
      readonly carry: 'settings';
      readonly secrets?: readonly string[];
      readonly local?: readonly string[];
    }
  | { readonly carry: 'secret' }
  | { readonly carry: 'pc'; readonly why: string };

/**
 * How the transfer treats one table of the studio's database: a saved `library` goes in the settings file (its rows bound to a
 * project go with the gallery when `projectRowsInGallery`), a `gallery` table in the gallery file, a `pc` table (logs, download
 * records, money spent, the database's own bookkeeping) in neither, with the reason.
 */
export type TableCarry =
  | { readonly carry: 'library'; readonly projectRowsInGallery?: true }
  | { readonly carry: 'gallery' }
  | { readonly carry: 'pc'; readonly why: string };

/** The one table of what the two files carry: every section of `config.json` and every table of the database, by name. */
export interface TransferTable {
  readonly sections: Readonly<Record<string, SectionCarry>>;
  readonly tables: Readonly<Record<string, TableCarry>>;
}

/** What the studio has now: the sections its config schema names, every nested key's dotted path, and its database's tables. */
export interface TransferFacts {
  readonly sections: readonly string[];
  /** `section.key.sub…` for every key below a section (an array's element adds no step). */
  readonly nested: readonly string[];
  readonly tables: readonly string[];
}

/** A nested key whose name says it holds a secret or a path of the PC. */
const SECRET_WORD = /key|token|password|hash|secret/i;
const PATH_WORD = /folder|path|dir|root/i;

/** Whether a nested key that looks like a secret or a path is accounted for by its section's row. */
const nestedNamed = (path: string, table: TransferTable): boolean => {
  const [section = '', first = '', ...rest] = path.split('.');
  const leaf = rest.at(-1) ?? first;
  if (!SECRET_WORD.test(leaf) && !PATH_WORD.test(leaf)) {
    return true;
  }
  const row = table.sections[section];
  if (row?.carry !== 'settings') {
    return true;
  }
  return [...(row.secrets ?? []), ...(row.local ?? [])].includes(first);
};

/**
 * What the table fails to name: a config section, a database table, or a nested key named like a secret or a path inside a carried
 * section that the section's row neither lists as a secret nor as this PC's own. The gate's check: empty, or a feature was left out.
 */
export const transferTableGaps = (table: TransferTable, facts: TransferFacts): string[] => [
  ...facts.sections
    .filter((key) => table.sections[key] === undefined)
    .map((key) => `config.${key}`),
  ...facts.tables.filter((name) => table.tables[name] === undefined).map((name) => `table ${name}`),
  ...facts.nested.filter((path) => !nestedNamed(path, table)).map((path) => `config.${path}`),
];

/** `value` without the keys named. */
const without = (value: unknown, keys: readonly string[]): unknown =>
  isRecord(value)
    ? Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)))
    : value;

/**
 * The sections of `config.json` (as stored) the settings file carries: every `settings` section without its `local` keys, its
 * `secrets` and the `secret` sections only with `secrets`; no `pc` section.
 */
export const exportSections = (
  stored: Readonly<Record<string, unknown>>,
  table: TransferTable,
  secrets: boolean,
): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [key, row] of Object.entries(table.sections)) {
    const value = stored[key];
    if (value === undefined || row.carry === 'pc' || (row.carry === 'secret' && !secrets)) {
      continue;
    }
    out[key] =
      row.carry === 'secret'
        ? value
        : without(value, [...(row.local ?? []), ...(secrets ? [] : (row.secrets ?? []))]);
  }
  return out;
};

/** A text shorter than this is no key: blanking it in a log would blank ordinary words and ids (`llm-1`) with it. */
export const SECRET_MIN_CHARS = 8;

/** The texts of `value` that are secrets: every text when `whole`, else only those under a key named like a secret. */
const secretTexts = (value: unknown, whole: boolean, name: string, into: Set<string>): void => {
  if (typeof value === 'string') {
    if ((whole || SECRET_WORD.test(name)) && value.length >= SECRET_MIN_CHARS) into.add(value);
    return;
  }
  const children: [string, unknown][] = Array.isArray(value)
    ? value.map((item): [string, unknown] => [name, item])
    : isRecord(value)
      ? Object.entries(value)
      : [];
  for (const [key, child] of children) {
    secretTexts(child, whole, key, into);
  }
};

/**
 * Every secret text `config.json` (as stored) holds, by the table: the whole of a `secret` section, the value a `settings` section
 * lists among its `secrets` (a key held right at that name), and anywhere, a `pc` section included, a text under a key named like a
 * secret (a server's or a connection's `key`, the password's hash). What leaves the PC in a support report has each of them blanked.
 */
export const secretValuesOf = (
  stored: Readonly<Record<string, unknown>>,
  table: TransferTable,
): string[] => {
  const found = new Set<string>();
  for (const [section, value] of Object.entries(stored)) {
    const row = table.sections[section];
    if (row?.carry === 'secret') {
      secretTexts(value, true, section, found);
      continue;
    }
    const listed = row?.carry === 'settings' ? (row.secrets ?? []) : [];
    for (const [key, child] of isRecord(value) ? Object.entries(value) : []) {
      // a listed key held right at its name is the key itself; inside a listed list only a key named like one is (not an address)
      secretTexts(child, listed.includes(key) && typeof child === 'string', key, found);
    }
  }
  return [...found];
};

/**
 * The sections a settings file carries, by name, whether or not they are stored (one at its defaults is absent from `config.json`
 * and from the file): every `settings` section, and the `secret` ones only with `secrets`. The manifest lists them, so an import
 * resets a section to its defaults only when the file says it carries it.
 */
export const carriedSections = (table: TransferTable, secrets: boolean): string[] =>
  Object.entries(table.sections)
    .filter(([, row]) => row.carry === 'settings' || (row.carry === 'secret' && secrets))
    .map(([key]) => key);

/** What an import writes: each section's new stored value (`undefined` removes it), the sections that change and those kept. */
export interface ImportedSections {
  readonly next: Readonly<Record<string, unknown>>;
  readonly changes: readonly string[];
  readonly kept: readonly string[];
}

/** This PC's values of `keys` laid under a section from the file: the file's value of a key wins only where it has one and `fileWins`. */
const keepKeys = (
  fromFile: unknown,
  here: unknown,
  keys: readonly string[],
  fileWins: (key: string) => boolean,
): unknown => {
  const file: Readonly<Record<string, unknown>> = isRecord(fromFile) ? fromFile : {};
  const mine: Readonly<Record<string, unknown>> = isRecord(here) ? here : {};
  // a key stays this PC's (its value, or none) unless the file wins it and carries one
  const ours = (key: string): boolean =>
    keys.includes(key) && !(fileWins(key) && file[key] !== undefined);
  const base = Object.fromEntries<unknown>([
    ...Object.entries(file).filter(([key]) => !ours(key)),
    ...keys
      .filter((key) => ours(key) && mine[key] !== undefined)
      .map((key): [string, unknown] => [key, mine[key]]),
  ]);
  return Object.keys(base).length === 0 && fromFile === undefined ? undefined : base;
};

/** The new stored value of one section, or `kept` when the section stays this PC's. */
const importedSection = (
  row: SectionCarry,
  fromFile: unknown,
  here: unknown,
): { value: unknown } | 'kept' => {
  if (row.carry === 'pc' || (row.carry === 'secret' && fromFile === undefined)) {
    return 'kept';
  }
  if (row.carry === 'secret') {
    return { value: isRecord(here) && isRecord(fromFile) ? { ...here, ...fromFile } : fromFile };
  }
  const secrets = row.secrets ?? [];
  const value = keepKeys(fromFile, here, [...(row.local ?? []), ...secrets], (key) =>
    secrets.includes(key),
  );
  return { value };
};

/**
 * The settings an import leaves: every section the file carries (`carried`, its manifest's list) becomes the file's (one it
 * carries at its defaults is removed, so the result equals the exporting studio's), with this PC's `local` keys kept and its secrets
 * kept wherever the file carries none; a section the file does not carry (an older studio's file, a key left unticked) and every
 * `pc` section stay as they are.
 */
export const importSections = (
  fromFile: Readonly<Record<string, unknown>>,
  here: Readonly<Record<string, unknown>>,
  table: TransferTable,
  carried: readonly string[],
): ImportedSections => {
  const next: Record<string, unknown> = {};
  const changes: string[] = [];
  const kept: string[] = [];
  for (const [key, row] of Object.entries(table.sections)) {
    const outcome = carried.includes(key) ? importedSection(row, fromFile[key], here[key]) : 'kept';
    if (outcome === 'kept') {
      kept.push(key);
      continue;
    }
    next[key] = outcome.value;
    if (JSON.stringify(outcome.value) !== JSON.stringify(here[key])) {
      changes.push(key);
    }
  }
  return { next, changes, kept };
};
