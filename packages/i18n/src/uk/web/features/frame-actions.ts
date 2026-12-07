import { conflictLines } from '../shared/lib/conflict-lines.ts';
import { plural } from '../shared/lib/plural.ts';
import { collection } from '../entities/collection.ts';
import { frame } from '../entities/frame.ts';
import { galleryMove } from '../entities/gallery-move.ts';
import { project } from '../entities/project.ts';
import { workspace } from '../entities/workspace.ts';
import { common } from '../../common.ts';

/** The Ukrainian words of `web/features/frame-actions`: the frame menu's rows, its toasts and refusals. */
export const frameActions = {
  /** Why «Збільшити» cannot work: no helper model of the kind is installed (`find` the way out's button). */
  noUpscaleModel: (find: string): string => `Немає моделі збільшення. ${find}`,
  noCutoutModel: (find: string): string => `Немає моделі вирізки фону. ${find}`,
  noRestorerModel: (find: string): string => `Немає моделі очищення. ${find}`,
  /** Why «Той самий кадр на іншій моделі» cannot work: the frame's own model is the only one installed (the row's short reason, then the whole line). */
  noOtherModelMeta: 'Немає іншої',
  noOtherModelLine: 'Немає іншої встановленої моделі',
  /** «Вибілити фон» on a frame whose ground is white already: the row's meta and its whole line. */
  whiteAlreadyMeta: 'Фон уже білий',
  whiteAlreadyLine: 'Фон уже білий: кадр уже вибілено',
  /** «Вибілити фон» on a frame whose edge is not white. */
  notWhiteMeta: 'Немає білого фону',
  notWhiteLine: 'Немає білого фону: край кадру не білий',
  /** The row of frames brought back from the trash (`frames` as «Кадр», «3 кадри»). */
  restored: (frames: string): string => `${frames} відновлено`,
  copyFailed: galleryMove.copyFailed,
  seedCopied: 'Сид скопійовано',
  imageCopied: 'Зображення скопійовано',
  saveFailed: 'Не вдалося зберегти',
  revealFailed: 'Не вдалося показати в теці',
  /** Why the viewer's controls wait: the gallery moves to another drive. */
  holdMoving: conflictLines.moving,
  /** Why the viewer's controls wait: a job reads the frame. */
  holdInUse: conflictLines.inUse,
  /** The words of the frame menu's rows and the viewer's buttons for the same acts. */
  rows: {
    open: 'Відкрити',
    openInCollection: 'Відкрити в колекції',
    ref: 'У референси',
    prompt: 'Промт у поле',
    params: 'Застосувати параметри',
    // Frame menu: send this frame's prompt and parameters to another model and generate there.
    otherModel: 'Той самий кадр на іншій моделі',
    // Frame menu: open the viewer on this frame against the frame it repeats on another model.
    compareOriginal: 'Порівняти з оригіналом',
    describe: 'Промт із зображення',
    edit: 'Правити',
    // Frame menu: generate the same frame again with a new seed.
    variants: 'Згенерувати ще раз',
    detail: common.areaKinds.detail,
    // The second level of «Деталізувати»: the whole frame (the old act) and the areas the viewer paints.
    detailWhole: 'Увесь кадр',
    detailAreas: 'Ділянки…',
    upscale: frame.job.procedure.upscale2048,
    upscaleTo: 'Збільшити…',
    crop: 'Кадрувати…',
    cutout: frame.job.procedure.cutout,
    whiten: frame.job.procedure.whiten,
    clean: frame.job.procedure.restore,
    save: 'Зберегти як…',
    contactSheet: 'Контактний аркуш',
    reveal: 'Показати в теці',
    copyImage: 'Копіювати зображення',
    copySeed: 'Копіювати сид',
    selectAll: 'Виділити все',
    toStart: workspace.menu.toStart,
    toEnd: workspace.menu.toEnd,
    /** What «Відкрити» reads over exactly two frames. */
    compare: 'Порівняти',
    move: 'Перемістити…',
    /** The «Обране» toggle: what pressing it does, by whether the frame is in it already. */
    favoriteOff: 'Прибрати з обраного',
    favoriteOn: 'Додати в обране',
    /** A named picture input of the model beside «У референси» (`label` lower-cased). */
    asInput: (label: string): string => `Як ${label}`,
    // Frame menu: the folder that holds «У референси» and the model's picture inputs.
    asReference: 'Як референс',
    // Frame menu: the folder of the helper acts (upscale, cut out the background, whiten, clean).
    process: 'Обробити',
    comment: 'Коментар…',
    collect: 'До добірки…',
    uncollect: 'Прибрати з добірки',
    like: 'Подобається',
    dislike: 'Не подобається',
    trash: 'У кошик',
    /** The trash view's last row, red. */
    purge: workspace.delete.purge,
    /** The anonymous session's «Перемістити…». */
    keepInCollection: 'Зберегти в колекцію…',
  },
  /** The row of the selection list that makes a collection to save into. */
  newSelection: collection.newName,
  /** The project picker's last row, opening the dialog. */
  moveElsewhere: 'Інше місце…',
  /** The typed long side's field of «Збільшити…». */
  longSide: {
    label: 'Довга сторона, px',
    check: 'Збільшити',
    /** The typed text is not a whole number of pixels. */
    notNumber: 'Довга сторона — ціле число px',
    /** The typed side passes what the resize takes (`max` px). */
    tooBig: (max: number): string => `Не більше ${String(max)} px`,
    /** The typed side is at or below the (only) frame's. */
    notAbove: (long: number): string => `Довга сторона кадру вже ${String(long)} px`,
    /** The typed side is at or below every selected frame's. */
    notAboveAny: 'Усі кадри вже такі великі',
  },
  /** What a toast says of frames an act leaves out: `frames` as «2 кадри» (lower-case). */
  skippedLongSide: (frames: string, side: number): string =>
    `Пропущено ${frames}: довга сторона вже від ${String(side)} px`,
  skippedTooBig: (frames: string, max: number): string =>
    `Пропущено ${frames}: понад ${String(max)} px`,
  skippedFrames: (frames: string, reason: string): string => `Пропущено ${frames}: ${reason}`,
  /** «У кошик» moved nothing and no reason is known. */
  trashFailed: 'Не вдалося в кошик',
  /** A batch trash refused because a job reads `busy` of `total` frames. */
  inWork: (busy: number, total: number): string => `У роботі ${String(busy)} з ${String(total)}`,
  /** A batch trash that failed after `went` of `total` frames had gone. */
  inTrash: (went: number, total: number): string => `У кошику ${String(went)} з ${String(total)}`,
  /** A procedure could not be queued and nothing names the cause. */
  queueFailed: 'Не вдалося поставити в чергу',
  /** The restore dialog's first row for frames of several projects. */
  backHome: 'На свої місця',
  newCollection: project.newCollection,
  restoreCollection: (name: string): string => `Відновити колекцію «${name}»`,
  verbMove: 'Перемістити',
  verbKeep: 'Зберегти',
  /** The dialog's question: `verb` the act's verb («Відновити», «Перемістити»). */
  placeQuestion: (verb: string, n: number): string =>
    n === 1 ? `${verb} кадр?` : `${verb} ${String(n)} ${plural.frame(n)}?`,
  workspaceLabel: workspace.newName,
  /** The dialog's project cell: «Куди» while the projects stand alone, «Колекція» under the workspace cell. */
  whereLabel: 'Куди',
  collectionLabel: 'Колекція',
  /** Collections that could not be brought back (`names` joined). */
  notRevived: (names: string): string => `Колекцію ${names} не відновлено`,
  notCreated: project.acts.addFailed,
  commentDeleted: 'Коментар видалено',
  commentAdded: 'Коментар додано',
  commentChanged: 'Коментар змінено',
  commentSaveFailed: 'Не вдалося зберегти коментар',
  commentDeleteFailed: 'Не вдалося видалити коментар',
  /** «Деталізувати» cannot work: the model cannot. */
  detailUnsupported: 'Цей кадр не деталізується',
  /** A picture from outside has no prompt yet: `label` is the describe act, `keys` its keycaps (may be empty). */
  describeFirst: (label: string, keys: string): string =>
    `Спершу ${label}${keys === '' ? '' : ` [${keys}]`}`,
  detailPending: 'Деталізація вже в черзі',
  /** The toast of a delete in the session (`frames` as «Кадр», «3 кадри»). */
  deleted: (frames: string): string => `${frames} видалено`,
  duplicatedOf: (made: number, asked: number): string =>
    `Продубльовано: ${String(made)} з ${String(asked)}`,
  duplicated: (made: number): string => `Продубльовано: ${String(made)}`,
  unfavorited: 'Прибрано з обраного',
  unfavoritedCount: (n: number): string => `Прибрано з обраного: ${String(n)}`,
  favorited: (frames: string): string => `${frames} додано в обране`,
  markFailed: 'Не вдалося змінити позначку',
  /** The name «Обране» wears in the toast that says the frames were in it already. */
  favoritesName: project.favorites,
  /** An anonymous session saved frames into a collection `name`. */
  savedIn: (name: string): string => `Збережено в «${name}»`,
  /** The history row of a move (`where` says to what). */
  moved: (frames: string, where: string): string => `${frames} перенесено: ${where}`,
  moveFailed: 'Не вдалося перемістити',
  openCollectionFailed: 'Не вдалося відкрити колекцію',
  /** «Очистити кошик» left `n` frames in the trash, `why` the line of the reason (lower-case). */
  left: (n: number, why: string): string => `Лишилось ${String(n)} ${plural.frame(n)}: ${why}`,
  leftInTrash: 'Лишилось у кошику',
  /** The question before frames are deleted for good: `more` when the trash is paged («100+»). */
  purgeQuestion: (label: string, n: number, more: boolean, versions: number): string =>
    `${label} ${String(n)}${more ? '+' : ''} ${plural.frame(n)}${versions > 0 ? ` і ${String(versions)} ${plural.version(versions)}` : ''}?`,
  modelGone: 'Моделі цього кадру вже немає',
  cannotRefine: 'Ця модель не вміє деталізувати',
  refineFailed: 'Не вдалося деталізувати',
  sheetFailed: 'Не вдалося зробити аркуш',
  inTrashFrames: (frames: string): string => `${frames} у кошику`,
  inTrashWithVersions: (frames: string, versions: number): string =>
    `${frames} і ${String(versions)} ${plural.version(versions)} у кошику`,
  /** The undo's toast of a trash (`frames` as «Кадр»). */
  brought: (frames: string): string => `${frames} повернуто`,
  hidden: (frames: string): string => `${frames} сховано`,
  voteLike: (frames: string): string => `${frames}: подобається`,
  voteDislike: (frames: string): string => `${frames}: не подобається`,
  voteCleared: (frames: string): string => `${frames}: голос знято`,
};
