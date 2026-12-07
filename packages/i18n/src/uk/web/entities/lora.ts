import { common } from '../../common.ts';
import { count } from '../../../plural.ts';

/** The Ukrainian words of `web/entities/lora`. */
export const lora = {
  /** The facts of a refused `loras.download` and of an empty page. */
  refusals: {
    unsupported: 'Не підходить до моделі',
    notFound: 'LoRA не знайдено',
    noDetail: common.noLora,
  },
  /** The popover's name for the fields the LoRA catalog has of its own (the shared ones read the assistant catalog's). */
  fields: {
    compat: 'Сумісність',
    base: 'Базова модель',
    triggers: 'Тригер-слова',
    // Filter: where the model came from (online catalog or the user's own file).
    origin: 'Походження',
    compatible: 'Сумісні',
    // Filter label: the LoRA has trigger words or example files (a presence filter).
    has: 'Є',
    own: 'Свої',
  },
  /** What a file's verdict says on hover and in its word. */
  fileState: {
    incompatible: 'Не підходить до цієї моделі',
    unknown: 'Файл не розпізнано',
    incompatibleWord: common.incompatible,
    uncheckedWord: common.unchecked,
  },
  /** The sort the LoRA hub has beside the shared ones, and the facts line. */
  hub: {
    updated: 'Оновлені',
    /** «3 файли»: a repo's file count after its facts; `shown` is the figure as written. */
    files: (n: number, shown: string): string =>
      `${shown} ${count('uk', n >= 1000 ? 5 : n, { one: 'файл', few: 'файли', many: 'файлів' })}`,
    updatedOn: (day: string): string => `оновлено ${day}`,
  },
  /** The tags of a card and their hovers (the author's reads the assistant catalog's). */
  row: {
    base: (name: string): string => `Базова модель: ${name}`,
    forEditing: 'Для редагування',
    files: (count: string): string => `Файли: ${count}`,
    unreadable: 'Заголовок не прочитано: сумісність не перевірено',
  },
  /** What an empty list says when Civitai alone is chosen for a model with no Civitai base name. */
  noCivitai: 'Для цієї моделі на Civitai LoRA немає',
  /** Where an installed file's trigger words came from. */
  wordsSource: {
    user: 'свої',
    card: 'з картки',
    file: 'з файлу',
    readme: 'з опису',
    examples: 'з прикладів',
  },
};
