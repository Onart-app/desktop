import { common } from '../../common.ts';

/** The Ukrainian words of `web/shared/ui`: the shared components' labels, hints and toasts. */
export const ui = {
  /** The one word for going back; every back button reads it. */
  back: common.back,
  /** The one word for closing a window, a toast, a panel. */
  close: common.close,
  /** Removes one tag, one reference, one chip. */
  remove: common.remove,
  /** The rename action and the rename check's name. */
  rename: 'Перейменувати',
  /** The «more» button that opens the rest of the controls. */
  more: common.more,
  /** The filter button's name. */
  filters: 'Фільтри',
  /** One frame as an image's accessible name. */
  frame: common.frame,
  /** Zoom to fit the area. */
  fit: 'Вписати',
  /** Zoom out. */
  zoomOut: 'Зменшити',
  /** The «actions» button of a menu row. */
  actions: 'Дії',
  /** The name of the access address as a QR code. */
  qrAddress: 'QR-код адреси',
  /** The «Space» keycap's text. */
  keySpace: 'Пробіл',

  /** An address cell: what stands in place of the address and its two buttons. */
  addressCell: {
    noNetwork: 'немає мережі',
    copyAddress: 'Копіювати адресу',
  },
  /** The agent strip's line over the canvas. */
  agentStrip: 'агент працює',
  /** A catalog card's counters. */
  catalogStats: { likes: 'Вподобання' },
  /** A catalog's head: the sort, the installed switch, the removed tag toast and the reset. */
  catalogHead: {
    sort: 'Сортування',
    installedOnly: 'Лише встановлені',
    /** The toast of a filter tag taken off. */
    removed: (tag: string): string => `Прибрано: ${tag}`,
    /** The tag's remove button. */
    removeTag: (tag: string): string => `Прибрати: ${tag}`,
    reset: 'Скинути',
  },
  /** A chip's meta input. */
  chip: { valueOf: (label: string): string => `${label}: значення` },
  /** A field's clear act, as the history says it. */
  field: {
    cleared: 'Очищено',
    clearedNamed: (name: string): string => `Очищено: ${name}`,
  },
  /** The filter popover's panes. */
  filterPopover: {
    fields: 'Поля фільтра',
    search: (field: string): string => `Пошук: ${field}`,
  },
  /** The hub pages (a model's page, a catalog's list). */
  hub: {
    waitDetail: 'Отримання даних',
    waitList: 'Отримання списку',
    waitDefault: 'Отримання',
    nothingFound: common.nothingFound,
    // Empty search: the item is not in the saved (offline) copy of the catalog list.
    notInSaved: 'Немає у збереженому списку',
    noModelsForFilters: 'Немає моделей для цих фільтрів',
    readme: 'Опис',
    viewImage: (n: number): string => `Переглянути зображення ${String(n)}`,
    previousPage: 'Попередні',
    nextPage: 'Наступні',
    searchAll: (text: string): string => `Шукати “${text}” на всьому Hugging Face`,
  },
  /** The image stage: the compare switch and the footer's controls. */
  imageStage: {
    compareCurtain: 'Шторка',
    compareSide: 'Поруч',
    previousFrame: 'Попередній кадр',
    nextFrame: 'Наступний кадр',
    normalView: 'Звичайний вигляд',
    fullArea: 'На всю область',
    boundary: 'Межа',
    compare: 'Порівняння',
    swap: 'Поміняти місцями',
    scale: common.scale,
  },
  /** The image viewer. */
  imageViewer: {
    /** The dialog's name: the title and the place in the row. */
    dialog: (args: { title: string; index: number; total: number }): string =>
      `${args.title}: зображення ${String(args.index)} з ${String(args.total)}`,
    previous: 'Попереднє зображення',
    next: 'Наступне зображення',
    originalUnavailable: 'Оригінал недоступний',
    unavailable: 'Зображення недоступне',
  },
  /** A menu: the rename field's name and the «other server» row. */
  menu: {
    name: common.name,
    // Assistant menu switch: use a connected cloud or other server instead of the local model.
    otherServer: 'Інший сервер',
  },
  /** A reference circle's remove button. */
  refCircleRemove: (name: string): string => `${name}: Прибрати`,
  /** The restore dialog's empty cell. */
  restoreDialog: { pickCollection: common.chooseCollection },
  /** A slider's number field. */
  sliderNumber: (label: string): string => `${label}: число`,
  /** A stepper's two buttons. */
  stepper: { less: common.less, more: 'Більше' },
  /** The toasts the shared host says. */
  toast: {
    nothingToUndo: 'Нічого скасовувати',
    nothingToRedo: 'Нічого повертати',
    /** A press that undid a row that has no words of its own. */
    undone: (label: string): string => `Скасовано — ${label}`,
    cannotUndo: (label: string): string => `Не вдалося скасувати: ${label}`,
    cannotRedo: (label: string): string => `Не вдалося повернути: ${label}`,
    notCopied: 'Не скопійовано',
    copied: 'Скопійовано',
    orderChanged: 'Порядок змінено',
    orderFailed: 'Не вдалося змінити порядок',
  },
};
