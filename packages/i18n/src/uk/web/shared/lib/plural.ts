import { count } from '../../../../plural.ts';

/** «Кадр» for a number: the word alone (`2` → «кадри»). */
const frame = (n: number): string => count('uk', n, { one: 'кадр', few: 'кадри', many: 'кадрів' });

/** «Модель» for a number. */
const model = (n: number): string =>
  count('uk', n, { one: 'модель', few: 'моделі', many: 'моделей' });

/** «Файл» for a number. */
const file = (n: number): string => count('uk', n, { one: 'файл', few: 'файли', many: 'файлів' });

/**
 * The counted nouns of the interface, one function a noun (and a case, where Ukrainian has one): the word alone, or a whole
 * phrase with its number. A number's form is the language's own (`count`), so English gives two forms and Ukrainian three.
 */
export const plural = {
  frame,
  /** «Кадр» after «з» («з 1 кадру», «з 2 кадрів»): the genitive, whose few form is the many one. */
  frameGenitive: (n: number): string =>
    count('uk', n, { one: 'кадру', few: 'кадрів', many: 'кадрів' }),
  /** A count of frames as the subject of a fact: «Кадр», «3 кадри». */
  framesWord: (n: number): string => (n === 1 ? 'Кадр' : `${String(n)} ${frame(n)}`),
  /** The card's history: the versions that went with a card put in the trash. */
  version: (n: number): string => count('uk', n, { one: 'версія', few: 'версії', many: 'версій' }),
  /** The versions an edit added to a card. */
  newVersion: (n: number): string =>
    count('uk', n, { one: 'нова версія', few: 'нові версії', many: 'нових версій' }),
  /** A project's collections: the one owner of the word for the move's and the workspace delete's counts. */
  collection: (n: number): string =>
    count('uk', n, { one: 'колекція', few: 'колекції', many: 'колекцій' }),
  /** «Колекцію» in the accusative: the thing a delete takes («1 колекцію буде видалено»). */
  collectionAccusative: (n: number): string =>
    count('uk', n, { one: 'колекцію', few: 'колекції', many: 'колекцій' }),
  /** «Колекція» after «з»: the genitive, whose few form is the many one. */
  collectionGenitive: (n: number): string =>
    count('uk', n, { one: 'колекції', few: 'колекцій', many: 'колекцій' }),
  /** The imported reference images of a project. */
  reference: (n: number): string =>
    count('uk', n, { one: 'референс', few: 'референси', many: 'референсів' }),
  /** The prompts, negatives and styles a collection owns. */
  savedText: (n: number): string =>
    count('uk', n, {
      one: 'збережений текст',
      few: 'збережені тексти',
      many: 'збережених текстів',
    }),
  /** A workspace's named selections of frames. */
  selection: (n: number): string =>
    count('uk', n, { one: 'добірка', few: 'добірки', many: 'добірок' }),
  /** The notes on a workspace's board. */
  boardNote: (n: number): string =>
    count('uk', n, { one: 'нотатка дошки', few: 'нотатки дошки', many: 'нотаток дошки' }),
  /** The anonymous session's end question names its pictures so. */
  image: (n: number): string =>
    count('uk', n, { one: 'зображення', few: 'зображення', many: 'зображень' }),
  /** A profile's steps. */
  step: (n: number): string => count('uk', n, { one: 'крок', few: 'кроки', many: 'кроків' }),
  model,
  file,
  /** A number of models as a status line counts them: «1 модель», «64 моделі», «15 моделей». */
  modelCount: (n: number): string => `${String(n)} ${model(n)}`,
  /** A number of files: «1 файл», «2 файли», «5 файлів». */
  fileCount: (n: number): string => `${String(n)} ${file(n)}`,
};
