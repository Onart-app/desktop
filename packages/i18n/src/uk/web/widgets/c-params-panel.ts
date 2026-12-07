import { count } from '../../../plural.ts';
import { common } from '../../common.ts';
import { workspace } from '../entities/workspace.ts';
import { compose } from '../features/compose.ts';

/** «Семплер»: the engine's sampler cell, on the panel, in «Детальніше» and on a profile's page. */
const sampler = 'Семплер';
/** «Планувальник»: the scheduler cell, in the same three places. */
const scheduler = 'Планувальник';
/** «Детальніше»: the section's head and its tabs' group. */
const details = 'Детальніше';
/** «Назва профілю»: the profile name field's accessible name and the back row's field label. */
const profileName = 'Назва профілю';
/** «Перейменувати»: a profile's page row and a saved text's row. */
const rename = 'Перейменувати';
/** «Промт»: the prompt field's head and its clear name, and the prompt's noun at the start of a toast. */
const prompt = 'Промт';
/** «Стиль»: the styles folder of the bookmark's menu, a chosen style's noun and the toast's noun. */
const style = 'Стиль';
/** «Негатив»: the negative section's head. */
const negative = 'Негатив';

/** The Ukrainian words of `web/widgets/c-params-panel`: the parameters panel's labels, tooltips, saved-text menu and toasts. */
export const cParamsPanel = {
  /** The panel's accessible name. */
  title: common.parameters,
  modelsFailed: 'Моделі не завантажилися',
  chooseCollection: common.chooseCollection,
  /** The cell of the model's files on the download chain: `percent` is the formatted share. */
  filesDownloading: (percent: string): string => `Файли моделі завантажуються: ${percent}`,
  sampler,
  scheduler,
  /** The format row: the count stepper and its two buttons. */
  count: 'Кількість',
  fewer: 'Менше кадрів',
  more: 'Більше кадрів',
  /** Why the count stands still while the draft edits its base: an edit makes one frame. */
  editOneFrame: 'Редагування робить один кадр',
  /** The size row: the two sliders and the lock between them, by whether the proportions are locked. */
  width: 'Ширина',
  height: 'Висота',
  unlockRatio: 'Зняти фіксацію пропорцій',
  lockRatio: 'Зафіксувати пропорції',
  /** The seed's cell. */
  noSeedYet: 'Ще немає сиду',
  makeRandom: 'Зробити випадковим',
  fixSeed: 'Зафіксувати сид',
  random: 'випадковий',
  /** The knob menu: the model's own choice and the way back to it. */
  byModel: 'за моделлю',
  asModel: (value: string): string => `Як у моделі: ${value}`,
  /** The extra input zones: the label of a drop zone and of its button (`label` names the input). */
  addTo: (label: string): string => `Додати: ${label}`,
  /** The LoRA row. */
  findLora: 'Знайти LoRA',
  loraVerdict: { incompatible: common.incompatible, unknown: common.unchecked },
  loraStrength: (value: string): string => `Сила ${value}: колесо або клік`,
  /** The model cells. */
  findLlm: 'Знайти LLM',
  modelAndAssistant: 'Модель і асистент',
  /** The «Модель» menu's filter: the group's accessible name and its three choices (all models, this PC's, the servers'). */
  modelFilter: { label: 'Джерело моделей', all: common.all, pc: 'Цей ПК', servers: 'Сервери' },
  /** The search at the top of a long «Модель» menu: its placeholder (the menu's own rows are searched, nothing is asked of the studio). */
  modelSearch: 'Знайти модель у списку',
  noHelper: workspace.look.noIcons,
  /** «Детальніше»: the section, its tabs and the head's tooltip over the knobs that left the model's own. */
  details,
  // List of parameters that differ from the frame they were taken from.
  departed: (list: string): string => `Змінено: ${list}`,
  /** The negative section. */
  negative,
  negativeDead: 'При cfg 1 негатив не діє',
  negativeOff: 'Вимкнути негатив',
  negativeOn: 'Увімкнути негатив',
  negativePlaceholder: 'Що виключити',
  /** The prompt block. */
  prompt,
  whatToChange: 'Що змінити',
  /** The head of the detail areas' block under the references: how many areas the painted mask holds (its slider reads «Сила»). */
  detailAreas: (n: number): string =>
    `${common.detail}: ${String(n)} ${count('uk', n, { one: 'ділянка', few: 'ділянки', many: 'ділянок' })}`,
  /** The detail strength before he moves it: the word on the slider. */
  detailAuto: common.auto,
  /** The tooltip of «Авто»: the strength of an area whose short side is under `side` (with its unit), and of every other area. */
  detailAutoHint: (small: string, plain: string, side: string): string =>
    `${common.auto}: ${small} для ділянки, коротша сторона якої менша за ${side}, інакше ${plain}`,
  /** The head of the remove areas' line under the references: how many areas the painted mask holds to take away. */
  removeAreas: (n: number): string =>
    `${common.areaKinds.remove}: ${String(n)} ${count('uk', n, { one: 'ділянка', few: 'ділянки', many: 'ділянок' })}`,
  styleChip: (name: string): string => `Стиль «${name}»`,
  clearTransparency: 'Зняти прозорість',
  makeTransparent: 'Зробити фон прозорим',
  pastePrompt: 'Вставити промт кадру',
  promptPlaceholder: 'Опис кадру',
  /** The references zone. */
  refs: {
    title: 'Референси',
    add: 'Додати референс',
    addZone: 'Додати в референси',
    overLimit: 'Понад ліміт моделі',
    remove: common.remove,
  },
  /** The helper's square under the panel. */
  helper: {
    waitsGpu: 'Асистент чекає GPU',
    writes: 'Асистент пише промт',
    reads: 'Асистент читає кадр',
    /** The square's tooltip at rest: what it will do (`departed` is the changed fields joined, empty for none). */
    doLabel: (arg: { create: boolean; negative: boolean; departed: string }): string =>
      `${arg.create ? 'Написати' : 'Виправити'} промт${arg.negative ? ' і негатив' : ''}${arg.departed === '' ? '' : ` (змінено: ${arg.departed})`}`,
    /** The history row of a helper's run. */
    corrected: 'Промт від асистента',
    unavailable: 'Асистент промту недоступний',
    negativeSame: 'Негатив без змін.',
    negativeTail: (parts: string): string => `Негатив: ${parts}.`,
  },
  /** The profile header and the profile page. */
  profile: {
    custom: 'Свій',
    builtin: 'Вбудовані',
    mine: common.mine,
    name: profileName,
    saveChanges: 'Зберегти зміни',
    save: 'Зберегти профіль',
    menu: 'Профілі',
    /** The profile menu's last row, shown while the draft holds a LoRA: sets what the chosen LoRAs' own files and cards recommend. */
    loraRecommended: 'Рекомендовані налаштування LoRA',
    actions: 'Дії профілю',
    rename,
  },
  /** The bookmark's menu of saved texts and its toasts (`noun` is one of `noun`'s words). */
  presets: {
    /** The accessible name of the bookmark, by the field. */
    label: { prompt: 'Збережені промти', negative: 'Набори негативу' },
    /** The kind's noun in a menu row: «Зберегти промт». */
    noun: { prompt: 'промт', negative: compose.field.negative, style: compose.field.style },
    /** The kind's noun at the start of a toast: «Промт збережено». */
    toastNoun: { prompt, negative: 'Набір', style },
    /** The name a saved text with no word of its own gets, by kind; the SPA sends it as `fallback`. */
    fallback: { prompt, negative, style },
    styles: style,
    sessionSave: 'У сеансі не зберігається',
    save: (noun: string): string => `Зберегти ${noun}`,
    saveInProject: (noun: string): string => `Зберегти ${noun} у колекції`,
    savedAlready: (name: string): string => `Уже збережено: «${name}»`,
    restore: 'Повернути вбудовані',
    restoreHint: 'Вбудовані негативи знову такі, як були',
    chooseStyle: 'Обрати стиль',
    insertInto: (noun: string): string => `Вставити в ${noun}`,
    replaceNoun: (noun: string): string => `Замінити ${noun}`,
    saveHere: 'Зберегти сюди',
    rename,
    duplicate: (name: string): string => `Такий текст уже збережено: «${name}»`,
    saved: (arg: { noun: string; name: string }): string => `${arg.noun} збережено: «${arg.name}»`,
    renamed: (arg: { noun: string; name: string }): string =>
      `${arg.noun} перейменовано: «${arg.name}»`,
    updated: (arg: { noun: string; name: string }): string => `${arg.noun} оновлено: «${arg.name}»`,
    deleted: (arg: { noun: string; name: string }): string => `${arg.noun} видалено: «${arg.name}»`,
    notRestored: (name: string): string => `Не повернуто: цей текст уже збережено як «${name}»`,
    builtinRestored: (n: number): string => `Вбудовані набори повернено: ${String(n)}`,
    /** A built-in negative refused «Зберегти сюди»: it keeps its text. */
    builtinKept: 'Вбудований набір не змінюється',
    notRenamed: workspace.acts.renameFailed,
    notDeleted: workspace.delete.failed,
    notBuiltinRestored: 'Не повернено',
  },
};
