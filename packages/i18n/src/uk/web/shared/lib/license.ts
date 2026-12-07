import { common } from '../../../common.ts';

/** The Ukrainian words of `web/shared/lib/license`: what a licence allows, and the names of Civitai's own codes. */
export const license = {
  /** What each class means, short enough for a tooltip. */
  meaning: {
    yes: 'Дозволяє комерційне використання',
    no: 'Лише некомерційне використання',
    restricted: 'Комерційне використання з умовами',
    outputs: 'Кадри можна продавати, ваги — ні',
    unknown: 'Умови не перевірено',
  },
  /** The name of a licence nobody has read: the hint's bracket says it when the backend names none. */
  unread: 'невідома',
  /** The names of Civitai's own licence codes: a page and a tooltip say the name, never the code. */
  codeNames: {
    'civitai-sell': 'Civitai: можна продавати модель',
    'civitai-use': 'Civitai: можна продавати зображення',
    'civitai-none': 'Civitai: лише некомерційно',
    // Hugging Face's own code for a licence the repo describes in its own text
    other: 'інша ліцензія',
  } as Readonly<Record<string, string>>,
  /** The tooltip of a licence cell. */
  hint: (fact: string): string => `${common.license}: ${fact}`,
};
