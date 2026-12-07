import { HELPER_KINDS, HELPER_KINDS_WITHOUT_DEFAULT } from '@onart/contracts';

import { hubFileSlot } from '../../shared/lib/index.ts';
import { defaultWord, findInCatalog, noFileWord, noModelsWord } from './words.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';
import type { HelperKind, HelperRow, HelpersSettings } from '@onart/contracts';

/** The kinds that have a model cell of their own in «Локальний рушій» (the preview decoder's is the previews' own). */
export type PickKind = Exclude<HelperKind, 'preview-decoder'>;

/** Whether `kind` is one with a cell of its own. */
const isPickKind = (kind: HelperKind): kind is PickKind => kind !== 'preview-decoder';

/** The kinds that have a model cell of their own, in the order of the catalog. */
export const PICK_KINDS: readonly PickKind[] = HELPER_KINDS.filter(isPickKind);

/** The prefix of a menu value that names a file. */
const FILE = 'file:';

/** The value of the menu's action row that leaves for the catalog at the cell's kind. */
export const FIND_VALUE = '__find-in-catalog';

/** What the trailing slot of a cell says of the chosen file: nothing while it is here, else the download icon and, while it is fetched, its percent. */
export interface CellState {
  /** The chosen file is not on this PC: the slot holds the download icon. */
  absent: boolean;
  /** «у черзі» or «42%» while a download of it runs, else null. */
  word: string | null;
}

/** One model cell of a kind, as a pure function of the rows and the setting (`pickCell`). */
export interface PickCell {
  /** The menu: the models of the kind that are here; with none, «Немає моделей» and the way to the catalog. */
  entries: MenuEntry[];
  /** The chosen row of the menu (`c-cell-select`'s multi value): the model; empty while none is. */
  value: string[];
  /** What the cell reads: the chosen model's name. */
  summary: string;
  state: CellState;
  /** The row the setting names, or the installed model the studio runs while none is named. */
  chosen: HelperRow | undefined;
}

/** A file name as the setting and the folder spell it: a backslash is a slash, case is not told apart. */
const normal = (file: string): string => file.replaceAll('\\', '/').toLowerCase();

/** The name of a file nothing in the catalog knows: its last segment without the extension. */
export const nameOfFile = (file: string): string =>
  (file.replaceAll('\\', '/').split('/').at(-1) ?? file).replace(/\.[^.]+$/, '');

/** Whether the row's file is on this PC. */
const isHere = (row: HelperRow): boolean => row.state.state === 'present';

/**
 * The picks as the cells and the acts read them. A ×1 model picked while it was listed as an upscaler (`helpers.upscaler` names a file
 * of `restorers`) reads as the restorer's pick, and the upscaler's reads as its default; nothing in the settings is rewritten.
 */
export function effectivePicks(
  picks: HelpersSettings | undefined,
  restorers: readonly HelperRow[] | undefined,
): HelpersSettings | undefined {
  const stored = picks?.upscaler;
  if (picks === undefined || stored === undefined) {
    return picks;
  }
  if (restorers?.some((row) => normal(row.file) === normal(stored)) !== true) {
    return picks;
  }
  const rest = { ...picks };
  delete rest.upscaler;
  return picks.restorer === undefined ? { ...rest, restorer: stored } : rest;
}

/**
 * The model a kind runs, as the studio reads it: the file the setting names (whatever its state: a pick that went missing is read as gone,
 * never swapped), or with none named the studio's own model (the crown) when it is installed, or for a kind with no model of the studio's
 * the first installed one of `rows` (the studio's order) that can run; none otherwise, whatever else is installed.
 * `picked` is the row of the setting's file when `rows` do not hold it.
 */
export function chosenHelper(
  kind: PickKind,
  rows: readonly HelperRow[],
  picks: HelpersSettings | undefined,
  picked: HelperRow | undefined,
): HelperRow | undefined {
  const wanted = picks?.[kind];
  if (wanted === undefined) {
    return HELPER_KINDS_WITHOUT_DEFAULT.includes(kind)
      ? rows.find((row) => isHere(row) && row.reason === undefined)
      : rows.find((row) => row.crown && isHere(row));
  }
  return [...rows, ...(picked === undefined ? [] : [picked])].find(
    (row) => normal(row.file) === normal(wanted),
  );
}

/**
 * The cell of one kind: its menu holds only the models of the kind that are here (`rows` in the studio's order), never one he did not install. With none installed
 * it reads «немає» and the menu says «Немає моделей» and leads to the catalog; with some installed and none chosen it reads «немає» too and the menu lists them; a picked file that went missing keeps its own row, marked, with the
 * download icon in the trailing slot. A pick names a file under the kind's folder; picking loads and downloads nothing.
 */
export function pickCell(
  kind: PickKind,
  rows: readonly HelperRow[],
  picks: HelpersSettings | undefined,
  picked: HelperRow | undefined,
): PickCell {
  const wantedFile = picks?.[kind];
  const chosen = chosenHelper(kind, rows, picks, picked);
  const stray = chosen !== undefined && !isHere(chosen) ? chosen : undefined;
  const entries = modelEntries(rows.filter(isHere), stray);
  if (wantedFile === undefined && chosen === undefined) {
    return {
      entries,
      value: [],
      summary: '',
      state: { absent: false, word: null },
      chosen: undefined,
    };
  }
  return {
    entries,
    value: [`${FILE}${chosen?.file ?? wantedFile ?? ''}`],
    summary: chosen?.name ?? nameOfFile(wantedFile ?? ''),
    state: stateOf(chosen),
    chosen,
  };
}

/** The way to the catalog, after a divider: the menu's last row. */
const findRow = (): MenuEntry => ({
  value: FIND_VALUE,
  label: findInCatalog(),
  icon: 'search',
  action: true,
});

/** The models of the menu: what is here, and the picked file that is gone (marked); with nothing here, the one state that says so and the way to the catalog. */
function modelEntries(here: readonly HelperRow[], stray: HelperRow | undefined): MenuEntry[] {
  const listed = [...here, ...(stray === undefined ? [] : [stray])].map((row): MenuEntry => ({
    value: `${FILE}${row.file}`,
    label: row.name,
    radio: true,
    meta: [
      ...(row.scale === undefined ? [] : [`×${String(row.scale)}`]),
      ...(row.crown ? [defaultWord()] : []),
      ...(isHere(row) ? [] : [noFileWord()]),
    ],
  }));
  if (here.length > 0) {
    return listed;
  }
  return [
    ...(listed.length === 0 ? [{ head: noModelsWord(), note: true }] : listed),
    'sep',
    findRow(),
  ];
}

/** The state of the chosen file: here, or not (the row is unknown, missing, queued or downloading). */
function stateOf(chosen: HelperRow | undefined): CellState {
  if (chosen !== undefined && isHere(chosen)) {
    return { absent: false, word: null };
  }
  const slot =
    chosen === undefined
      ? null
      : hubFileSlot(
          chosen.id,
          { path: chosen.file, bytes: chosen.bytes ?? 0, state: chosen.state },
          false,
          {
            failures: {},
            phone: false,
          },
        );
  return { absent: true, word: slot?.running === true ? slot.word : null };
}

/** The file a new value of the cell's menu chose against the old one (the value that was not chosen before), as the setting spells it; null when nothing new was chosen (a radio pressed twice). */
export function pickOfChange(next: readonly string[], before: readonly string[]): string | null {
  const added = next.find((value) => !before.includes(value));
  return added?.startsWith(FILE) === true ? added.slice(FILE.length) : null;
}
