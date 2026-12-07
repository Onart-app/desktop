import { workspace } from './workspace.ts';

/** The Ukrainian words of `web/entities/collection`: a collection is the user's named selection of frames («добірка»). */
export const collection = {
  /** The base of the name a selection made at once gets («Нова добірка 2»). */
  newName: 'Нова добірка',
  gone: 'Добірки вже немає',
  /** «Уже в «Персонажі»»: a put when every frame was in already (also for «Обране»). */
  alreadyIn: (name: string): string => `Уже в «${name}»`,
  /** «Кадр додано до «Персонажі»», «3 кадри додано до «Персонажі»»: `frames` is the counted noun. */
  put: (frames: string, name: string): string => `${frames} додано до «${name}»`,
  /** «Кадр прибрано з «Персонажі»». */
  taken: (frames: string, name: string): string => `${frames} прибрано з «${name}»`,
  notIn: (name: string): string => `Немає в «${name}»`,
  putFailed: 'Не додано до добірки',
  takeFailed: 'Не прибрано з добірки',
  removed: (name: string): string => `Добірку «${name}» видалено`,
  removeFailed: 'Добірку не видалено',
  createFailed: 'Добірку не створено',
  renamed: (name: string): string => `Добірку перейменовано: «${name}»`,
  renameFailed: workspace.acts.renameFailed,
};
