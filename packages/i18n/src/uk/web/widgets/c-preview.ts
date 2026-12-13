import { common } from '../../common.ts';
import { environment } from '../entities/environment.ts';
import { galleryMove } from '../entities/gallery-move.ts';
import { modelFiles } from '../entities/model-files.ts';
import { workspace } from '../entities/workspace.ts';
import { compose } from '../features/compose.ts';
import { frameActions } from '../features/frame-actions.ts';
import { cParamsPanel } from './c-params-panel.ts';

/** The Ukrainian words of `web/widgets/c-preview`: the viewer's buttons, its info panel and comparison, the area tools and its toasts. */
export const cPreview = {
  /** What an empty value reads as, in the info panel and in the comparison. */
  none: workspace.look.noIcons,
  /** «Кадр» while a frame loads, and the picture's alternative text. */
  frame: compose.chip.frame,
  /** The side panel's and the sheet's error: the frame could not be loaded. */
  unavailable: 'Кадр недоступний',
  retry: environment.retry,
  info: workspace.look.icons.info,
  close: common.close,
  back: common.back,
  /** The comparison's column: `mark` is «A» or «B». */
  frameOf: (mark: string): string => `Кадр ${mark}`,
  applyParams: frameActions.rows.params,
  applyParamsOf: (mark: string): string => `${frameActions.rows.params} ${mark}`,
  copyParams: 'Копіювати параметри',
  /** The votes' group, alone and in a comparison (`mark` is «A» or «B»). */
  rating: 'Оцінка',
  ratingOf: (mark: string): string => `Оцінка ${mark}`,
  like: frameActions.rows.like,
  dislike: frameActions.rows.dislike,
  /** The area mode's tools. */
  area: {
    brush: workspace.look.icons.brush,
    eraser: workspace.look.icons.eraser,
    hand: workspace.look.icons.hand,
    /** What the held Alt turns the brush into, and the eraser. */
    turnedBrush: 'пензель',
    turnedEraser: 'гумка',
    /** The tooltip of a tool: its name, its key and what the held Alt makes of it. */
    invertHint: (arg: { name: string; keys: string; turned: string }): string =>
      `${arg.name}\n${arg.keys}: ${arg.turned}`,
    /** The hand's tooltip: its key works while it is held. */
    handHint: (keys: string): string => `${workspace.look.icons.hand}\n${keys}: поки тримаєш`,
    tools: 'Знаряддя',
    redo: 'Повернути',
    removeSelection: 'Прибрати виділення',
    notApplied: 'Ділянку не застосовано',
    /** The mode's name at the stage's top centre: the areas painted, each kind shown as its icon. */
    title: 'Ділянки',
    /** The kind toggle: its name, the three kinds and what a drop of a kind's icon does. */
    kinds: 'Вид ділянки',
    kindRemove: common.areaKinds.remove,
    kindEdit: common.areaKinds.edit,
    kindDetail: common.areaKinds.detail,
    kindHint: (arg: { name: string }): string =>
      `${arg.name}\nПеретягни на ділянку, щоб змінити її вид`,
    /** The tool of the layout boxes (each thing of the picture where its box stands), and the count of them in the bar. */
    boxes: 'Рамки',
    /** A box was drawn past the most the model takes (`max`). */
    boxesFull: (max: number): string => `Рамок: максимум ${String(max)}`,
    /** The card of a box, by its number. */
    boxNumber: (number: number): string => `Рамка ${String(number)}`,
    /** The card's toggle: what the box holds. */
    boxKind: 'Що в рамці',
    /** A box that holds an exact text to write. */
    boxText: workspace.look.icons.type,
    /** A box that holds an object to draw. */
    boxObject: 'Обʼєкт',
    /** The field's placeholders: the exact words of a text box, the description of an object box. */
    boxTextWords: 'Що написано',
    boxObjectWords: 'Що там стоїть',
    boxDelete: 'Видалити рамку',
    /** After the Enter keycap: the key closes the card. */
    boxDone: 'готово',
    boxColour: workspace.look.color,
    colourYellow: workspace.look.colors.yellow,
    colourTeal: workspace.look.colors.teal,
    colourRed: workspace.look.colors.red,
  },
  /** The crop-and-canvas tool («Кадрувати…»): its floating bar, open and collapsed, and what it says of the result. */
  crop: {
    /** The open bar's head: the frame's size now, and the size it will be. */
    now: 'Зараз',
    will: 'Буде',
    width: cParamsPanel.width,
    height: cParamsPanel.height,
    lockRatio: cParamsPanel.lockRatio,
    unlockRatio: cParamsPanel.unlockRatio,
    /** The 3×3 grid: where the old picture stands on the new canvas. */
    anchor: 'Розташування',
    /** One cell of the grid, by the place of the old picture. */
    anchors: {
      nw: 'Угорі ліворуч',
      n: 'Угорі',
      ne: 'Угорі праворуч',
      w: 'Ліворуч',
      c: 'Посередині',
      e: 'Праворуч',
      sw: 'Внизу ліворуч',
      s: 'Внизу',
      se: 'Внизу праворуч',
    } satisfies Record<'nw' | 'n' | 'ne' | 'w' | 'c' | 'e' | 'sw' | 's' | 'se', string>,
    /** What applying does, under «Буде». */
    grows: 'Домалюється',
    cuts: 'Обріжеться',
    growsAndCuts: 'Домалюється й обріжеться',
    scales: 'Змінюється масштаб',
    /** The result passes the model's own limits: the margin is drawn smaller and stretched. */
    pastLimits: 'Модель домалює в меншій якості',
    /** The outward drag stopped at the picture's edge: no model of the frame or the panel draws margins. */
    noGrow: 'Модель не домальовує поля',
    /** The apply's tooltip: the model that draws the margin. */
    drawnBy: (model: string): string => `Домальовує: ${model}`,
    /** The picture is scaled past its own pixels: one choice, asked once. */
    enlarged: 'Збільшення понад власні пікселі',
    redraw: 'Перемалювати моделлю',
    keep: 'Залишити як є',
    /** The picture's scale handle inside the frame. */
    scaleHandle: 'Масштаб знімка',
  },
  /** The comment field. */
  comment: {
    placeholder: common.comment,
    remove: 'Видалити коментар',
    charsLeft: (left: string): string => `Залишилось символів: ${left}`,
  },
  /** The info panel's blocks: the label of each and the word a copy toast calls it by. */
  block: {
    prompt: cParamsPanel.prompt,
    style: cParamsPanel.presets.styles,
    negative: cParamsPanel.negative,
    sent: 'Надіслано в модель',
    // Copy label: the full text sent to the model (prompt with style applied).
    sentCopy: 'промт для моделі',
    promptCopy: cParamsPanel.presets.noun.prompt,
    styleCopy: compose.field.style,
    negativeCopy: compose.field.negative,
    paramsCopy: compose.field.params,
    seedCopy: compose.field.seed,
    fileNameCopy: 'імʼя файлу',
  },
  /** The copy buttons' names and toasts (`what` is the value's word). */
  copy: {
    value: (what: string): string => `Копіювати ${what}`,
    row: (label: string): string => `Копіювати: ${label}`,
    name: (name: string): string => `Скопіювати імʼя: ${name}`,
    done: (what: string): string => `Скопійовано: ${what}`,
    failed: galleryMove.copyFailed,
  },
  /** The rows of the info panel. */
  row: {
    model: modelFiles.roles.diffusion,
    mode: common.mode,
    profile: 'Профіль',
    collection: frameActions.collectionLabel,
    references: cParamsPanel.refs.title,
    reference: compose.chip.reference,
    base: compose.chip.base,
    view: 'Переглянути',
    open: frameActions.rows.open,
    bytes: 'Обсяг',
    /** The turn of an uploaded picture: `time` is its upload time. */
    uploadedAt: (time: string): string => `Завантажено, ${time}`,
  },
  /** Why an action of the viewer cannot work. */
  refusal: {
    notGenerated: 'Кадр не згенеровано',
    alreadyBig: 'Кадр уже 2048 px чи більший',
    notInSession: 'Недоступно в сеансі',
    /** The reason every frame act gives while the stage shows a version that is still being drawn. */
    stillMaking: 'Кадр ще створюється',
  },
  /** The save dialog's PNG type. */
  pngWithMeta: 'PNG з метаданими',
  /** What the viewer's acts tell. */
  done: {
    upscaleFailed: 'Не вдалося збільшити',
    cutoutFailed: 'Не вдалося вирізати фон',
    restoreFailed: 'Не вдалося очистити кадр',
    whitenFailed: 'Не вдалося вибілити фон',
    revealFailed: frameActions.revealFailed,
    revealed: 'Показано в теці',
    saveFailed: frameActions.saveFailed,
    saved: common.saved,
  },
};
