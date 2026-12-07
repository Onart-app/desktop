import { PRESET_NAME_MAX, textKey } from '@onart/contracts';

import { cutAtWord, TRIGGER_CHIP_MAX } from '../../../features/compose/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { presetName, shortcutKeys } from '../../../shared/lib/index.ts';
import type { Keycaps } from '../../../shared/lib/index.ts';

import type { TriggerFolder } from '../../../features/compose/index.ts';
import type { MenuEntry } from '../../../shared/ui/index.ts';
import type { Preset, PresetId, PresetKind } from '@onart/contracts';

/** The saved-text menu's words. */
const t = () => w().web.widgets.cParamsPanel.presets;

/** What the bookmark's menu shows: the list (its folders open inside the menu itself), or one saved text's own actions. */
export type PresetMenuView = { kind: 'root' } | { kind: 'item'; id: PresetId };

/** Everything the menu's rows are made from. */
export interface PresetMenuState {
  /** The kind of the bookmark itself: its list is `presets`; the prompt's also has the styles folder. */
  host: PresetKind;
  /** The page shows a project (not the anonymous session): its own texts come first and «… у колекції» offers to save into it. */
  inProject: boolean;
  view: PresetMenuView;
  /** The saved texts of the bookmark's kind. */
  presets: readonly Preset[];
  /** The saved styles (the prompt's menu only). */
  styles: readonly Preset[];
  /** The LoRA folders with trigger words (the prompt's menu only). */
  folders: readonly TriggerFolder[];
  /** The field's text, trimmed as the studio keeps it; '' for an empty field. */
  fieldText: string;
  /** The page shows the anonymous session: a saved text lives in `studio.db` in the clear, so nothing is saved from here. */
  inSession: boolean;
  /** The saved text whose name is being typed in its row. */
  renamingId: PresetId | null;
  /** The saved text that flashes (just updated, or the holder of a refused copy). */
  pulsingId: PresetId | null;
  /** A built-in negative was changed or deleted (`changedBuiltinNegatives`): the negative's list ends with the row that brings the originals back. */
  builtinChanged: boolean;
}

/** The values of the rows and their prefixes (`item:<id>`, `lora:<name>`, `word:<index>:<folder>`); the styles folder's save rows have their own, as a pick does not say which folder it came from. */
export const ROW = {
  save: 'save',
  saveProject: 'save-project',
  saveStyle: 'save-style',
  saveStyleProject: 'save-style-project',
  styles: 'styles',
  restore: 'restore',
  back: 'back',
  item: 'item:',
  lora: 'lora:',
  word: 'word:',
} as const;

/** Why «Зберегти промт» is dim in the anonymous session: the saved text would outlive it, readable by agents. */
export const sessionSaveReason = (): string => t().sessionSave;

/** The noun of a kind in menu labels: «промт» / «негатив» / «стиль». */
const nounOf = (kind: PresetKind): string => t().noun[kind];

/** The field a kind's text goes into and is saved from: the negative's own, else the prompt (a style is written in the prompt and kept apart once chosen). */
const fieldNounOf = (kind: PresetKind): string =>
  t().noun[kind === 'negative' ? 'negative' : 'prompt'];

/** The `PresetId` a row value names, or null. */
export function itemIdOf(value: string): PresetId | null {
  return value.startsWith(ROW.item) ? (value.slice(ROW.item.length) as PresetId) : null;
}

/** The trigger word a row value names: its folder (a LoRA's file name) and its index in it, or null. */
export function wordOf(value: string): { folder: string; index: number } | null {
  if (!value.startsWith(ROW.word)) {
    return null;
  }
  const rest = value.slice(ROW.word.length);
  const colon = rest.indexOf(':');
  const index = Number(rest.slice(0, colon));
  return colon > 0 && Number.isInteger(index) ? { folder: rest.slice(colon + 1), index } : null;
}

/** The value of the row that saves the field as a text of `kind` (`inProject`: into the project), for the bookmark's own kind or the styles folder's. */
const saveValueOf = (kind: PresetKind, inProject: boolean): string => {
  if (kind === 'style') {
    return inProject ? ROW.saveStyleProject : ROW.saveStyle;
  }
  return inProject ? ROW.saveProject : ROW.save;
};

/** What the menu says on the save row of a text that is saved already (in that kind and place, as the studio compares). */
const savedAlready = (name: string): string => t().savedAlready(name);

/** The saved text the field repeats, in the place a row would save it to (`inProject`: the project's own), or undefined. */
function holderOf(
  state: PresetMenuState,
  kind: PresetKind,
  inProject: boolean,
): Preset | undefined {
  const key = textKey(state.fieldText);
  const list = kind === 'style' ? state.styles : state.presets;
  return state.fieldText === ''
    ? undefined
    : list.find((one) => (one.projectId !== undefined) === inProject && textKey(one.text) === key);
}

/** The rows that save the field: «Зберегти …» (global, Ctrl+S), and in a project «Зберегти … у колекції». Both stay open so the new row's name can be typed. */
function saveEntries(state: PresetMenuState, kind: PresetKind): MenuEntry[] {
  const noun = nounOf(kind);
  const row = (
    inProject: boolean,
    label: string,
    extra: { meta?: string; kbd?: Keycaps },
  ): MenuEntry => {
    const holder = holderOf(state, kind, inProject);
    return {
      value: saveValueOf(kind, inProject),
      label,
      icon: 'prompt-save',
      keep: true,
      disabled: state.inSession || state.fieldText === '' || holder !== undefined,
      ...(holder === undefined || state.inSession
        ? extra
        : { meta: savedAlready(presetName(holder)) }),
    };
  };
  return [
    row(false, t().save(noun), {
      // Ctrl+S saves the bookmark's own field: the styles have no key
      ...(state.inSession
        ? { meta: sessionSaveReason() }
        : kind === state.host
          ? { kbd: shortcutKeys('generate.save-prompt') }
          : {}),
    }),
    ...(state.inProject ? [row(true, t().saveInProject(noun), {})] : []),
  ];
}

/** One saved text's row of the list; a style carries its own icon. */
function itemRow(state: PresetMenuState, preset: Preset): MenuEntry {
  return {
    value: `${ROW.item}${preset.id}`,
    label: presetName(preset),
    icon: preset.kind === 'style' ? 'prompt-style' : 'prompt-insert',
    hint: preset.text,
    more: true,
    editing: state.renamingId === preset.id,
    maxlength: PRESET_NAME_MAX,
    pulse: state.pulsingId === preset.id,
  };
}

/** The saved texts of a list: the project's own first, a divider before the global ones. */
function savedRows(state: PresetMenuState, presets: readonly Preset[]): MenuEntry[] {
  const own = presets.filter((preset) => preset.projectId !== undefined);
  const global = presets.filter((preset) => preset.projectId === undefined);
  return [
    ...own.map((preset) => itemRow(state, preset)),
    ...(own.length > 0 && global.length > 0 ? ['sep' as const] : []),
    ...global.map((preset) => itemRow(state, preset)),
  ];
}

/** The words of a LoRA's folder, each a row that says which folder it is from. */
function wordRows(folder: TriggerFolder): MenuEntry[] {
  return folder.words.map((word, at): MenuEntry => {
    const value = `${ROW.word}${String(at)}:${folder.name}`;
    const label = cutAtWord(word, TRIGGER_CHIP_MAX);
    return label === word ? { value, label } : { value, label, hint: word };
  });
}

/**
 * The list: «Зберегти промт» [Ctrl+S] first (disabled over an empty field, and in the anonymous session,
 * where it says why; it stays open so the new row's name can be typed), in a project «Зберегти промт у колекції» after it,
 * the prompt's «Стиль» (a folder holding the styles: their own save rows and saved styles) and one folder per LoRA with trigger
 * words, then the saved texts, the project's own first and a divider before the global ones — a press inserts (a style: chooses),
 * `more` brings the item's own actions; the negative's list ends with «Повернути вбудовані» while a built-in one is changed or deleted.
 * With none saved the list is just the dimmed save row (no helper line, ui-look).
 */
function rootEntries(state: PresetMenuState): MenuEntry[] {
  const entries: MenuEntry[] = saveEntries(state, state.host);
  const styles = state.host === 'prompt';
  if (styles || state.folders.length > 0) {
    entries.push('sep');
    if (styles) {
      entries.push({
        value: ROW.styles,
        label: t().styles,
        icon: 'prompt-style',
        children: [...saveEntries(state, 'style'), 'sep', ...savedRows(state, state.styles)],
      });
    }
    for (const folder of state.folders) {
      entries.push({
        value: `${ROW.lora}${folder.name}`,
        label: folder.label,
        icon: 'folder',
        children: wordRows(folder),
      });
    }
  }
  entries.push('sep', ...savedRows(state, state.presets));
  if (state.host === 'negative' && state.builtinChanged) {
    entries.push('sep', {
      value: ROW.restore,
      label: t().restore,
      icon: 'revert',
      hint: t().restoreHint,
    });
  }
  return entries;
}

/**
 * One saved text's own actions (ui-controls «Collections»), under a back row named for it: the
 * click and Shift+click as rows («Вставити в промт» / «Замінити промт»; a style has «Обрати стиль» before them), the item's group — «Зберегти сюди» (the field's text
 * goes into this item; only while the field has a text that differs from the item's, never in the anonymous session) and «Перейменувати» [F2] —, then, red and
 * last, «Видалити» [Del]. A built-in negative has the same rows as his own: «Повернути вбудовані» at the list's end brings the originals back.
 */
function itemEntries(state: PresetMenuState, preset: Preset): MenuEntry[] {
  const noun = fieldNounOf(preset.kind);
  const use: MenuEntry[] = [
    // a style is chosen first; its text can also go into the prompt to be edited and saved back («Зберегти сюди»)
    ...(preset.kind === 'style'
      ? [{ value: 'choose', label: t().chooseStyle, icon: 'prompt-style' } satisfies MenuEntry]
      : []),
    { value: 'insert', label: t().insertInto(noun), icon: 'prompt-insert' },
    { value: 'replace', label: t().replaceNoun(noun), icon: 'prompt-replace' },
  ];
  const back: MenuEntry = { value: ROW.back, label: presetName(preset), icon: 'back', keep: true };
  const canSave = !state.inSession && state.fieldText !== '' && state.fieldText !== preset.text;
  return [
    back,
    'sep',
    ...use,
    'sep',
    ...(canSave
      ? [
          {
            value: 'update',
            label: t().saveHere,
            icon: 'prompt-update',
            keep: true,
          } satisfies MenuEntry,
        ]
      : []),
    {
      value: 'rename',
      label: t().rename,
      icon: 'rename',
      kbd: shortcutKeys('generate.chip-rename'),
      keep: true,
    },
    'sep',
    {
      value: 'delete',
      label: w().common.delete,
      icon: 'trash',
      kbd: shortcutKeys('generate.chip-remove'),
      danger: true,
      keep: true,
    },
  ];
}

/** The menu's entries for the view it is in; a view whose item is gone (deleted) shows the list. */
export function presetMenuEntries(state: PresetMenuState): MenuEntry[] {
  const { view } = state;
  if (view.kind === 'item') {
    const preset = [...state.presets, ...state.styles].find((one) => one.id === view.id);
    if (preset !== undefined) {
      return itemEntries(state, preset);
    }
  }
  return rootEntries(state);
}
