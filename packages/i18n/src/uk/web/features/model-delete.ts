import { count } from '../../../plural.ts';
import { workspace } from '../entities/workspace.ts';

/** The Ukrainian words of `web/features/model-delete`. */
export const modelDelete = {
  /** Why «Видалити» is disabled while a queued or running job uses the model. */
  busyReason: workspace.delete.busy,
  /** Why it is disabled while a file of the model is queued or downloading. */
  downloadingReason: 'Завантажується',
  modelDeleted: 'Модель видалено',
  loraDeleted: 'LoRA видалено',
  fileDeleted: 'Файл видалено',
  /** The toast after deleting a model's chosen quant, before what became chosen. */
  quantDeleted: 'Квант видалено',
  /** The quant that became the model's chosen one after a delete (toast). */
  nowChosen: (quant: string): string => `Обрано ${quant}`,
  /** The quant that will become chosen, after «Видалити ·» in the trash's tooltip. */
  becomesChosen: (quant: string): string => `обраним стане ${quant}`,
  /** After «Видалити ·» in the trash's tooltip: the delete takes the assistant's last quant. */
  assistantLeftEmpty: 'асистент залишиться без моделі',
  /** The toast after deleting the assistant's last quant. */
  assistantEmpty: 'Асистент без моделі',
  /** After the delete's own words (`Квант видалено | …`): the choice that named the deleted file could not be moved off it. */
  choiceStuck: 'Вибір не змінено',
  /** The toast after «Скасувати» brought the files back but could not put the choice back. */
  choiceNotBack: 'Файл повернуто, вибір не повернуто',
  /** A delete toast (`base`) with the profiles that named the deleted LoRA (`n` of them). */
  deletedFromProfiles: (base: string, n: number): string =>
    `${base} | у ${String(n)} ${count('uk', n, { one: 'профілі', few: 'профілях', many: 'профілях' })}`,
  /** The line of what stayed because another model needs it: the shared files (`n`) and the models that hold them. */
  keptShared: (n: number, users: string): string =>
    `Залишено ${String(n)} ${count('uk', n, { one: 'спільний файл', few: 'спільні файли', many: 'спільних файлів' })}: ${users}`,
  /** The quants a forced delete left without their vision file (`first`: the first, with «+N» when more). */
  withoutVision: (first: string): string => `Без зору: ${first}`,
  /** The models a forced delete of a shared file left without it (`first`: the first, with «+N» when more). */
  withoutFile: (first: string): string => `Без файлу: ${first}`,
  /** A refused delete: the model is not there any more. */
  modelGone: 'Моделі вже немає',
  nothingToDelete: 'Нічого видаляти',
  /** A file a refused delete or undo found in use. */
  fileInUse: 'Файл зайнятий',
  /** A refused delete of a file he placed by hand: it is bigger than the Recycle Bin of its drive, which would delete it for good. */
  recycleTooBig: 'Завеликий для Кошика Windows',
  /** A refused delete of a file he placed by hand: the Recycle Bin is switched off for its drive. */
  recycleOff: 'Кошик вимкнено для диска',
  /** The one question after that refusal: his file goes for good at the end of the undo window, as Explorer asks it. */
  forGoodTitle: 'Видалити цей файл назавжди?',
  /** The one question before deleting a file other installed models need; the models are named under it. */
  sharedTitle: 'Видалити спільний файл?',
  /** A refused undo: the hold is over. */
  undoExpired: 'Час на скасування вийшов',
  /** A refused undo: the place is taken again. */
  placeTaken: 'Місце вже зайняте',
};
