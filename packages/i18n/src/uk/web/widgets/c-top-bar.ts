import { common } from '../../common.ts';
import { count } from '../../../plural.ts';
import { project } from '../entities/project.ts';
import { cParamsPanel } from './c-params-panel.ts';
import { cPreview } from './c-preview.ts';

/** The Ukrainian words of `web/widgets/c-top-bar`: the bar's tooltips and the words of its popovers. */
export const cTopBar = {
  /** The action history's list. */
  history: {
    /** The head, also the icon's tooltip. */
    title: 'Історія дій',
    empty: 'Дій ще не було',
    // Tooltip: make the undone actions final and drop them from the redo list.
    applyTip: 'Прибрати скасовані дії',
    rollBack: 'Відкотити по цю дію',
    bringAll: 'Повернути все',
    bringBack: 'Повернути по цю дію',
  },
  /** The notifications list. */
  notifications: {
    /** The head, also the icon's tooltip. */
    title: 'Сповіщення',
    empty: 'Сповіщень ще не було',
  },
  /** The tooltip of the update button (its word is the update row's «Оновити»): the version that is out. */
  updateTip: (version: string): string => `Доступна версія ${version}`,
  /** The update button's word while the update runs (it stands grey, beside the percent). */
  updating: 'Оновлюю',
  /** Its tooltip: a press opens the update window with the progress. */
  updatingTip: 'Показати, як іде оновлення',
  /** The «more» sheet: its button and its two rows. */
  moreEntries: {
    menu: 'Меню',
    keys: 'Показати всі клавіші',
    phone: 'Відкрити на телефоні',
  },
  /** The keyboard window's name. */
  keysWindow: 'Клавіші',
  /** The phone address window's two cells. */
  phoneAddress: {
    pc: common.addressPc,
    others: common.addressOthers,
  },
  /** The memory pill and window. */
  memory: {
    settings: 'Налаштування памʼяті',
    autoLoad: 'Автоматично завантажувати',
    noData: (label: string): string => `${label} — немає даних`,
    /** The tooltip of the figure right of the RAM half's icon: the processor's load. */
    loadCpu: 'Навантаження процесора',
    /** The tooltip of the figure right of the VRAM half's icon: the graphics card's load. */
    loadGpu: 'Навантаження відеокарти',
    open: (label: string): string => `Відкрити «${label}»`,
    // Memory readout: the numbers are old; the time of the last update follows.
    stale: (clock: string): string => `дані застаріли | ${clock}`,
  },
  /** The queue pill and window. */
  queue: {
    title: 'Черга',
    /** Frames only wait their turn: the pill's and the tooltip's word, and the downloads' queued state. */
    waiting: common.queued,
    paused: 'На паузі',
    waitingModel: 'Чекає модель',
    waitingGpu: 'Чекає GPU',
    empty: 'Черга порожня',
    pausedQueue: 'Черга на паузі',
    clear: 'Очистити чергу',
    resume: 'Продовжити чергу',
    pause: 'Пауза черги',
    /** The two buttons under the top block's line: what a press does, in one word each (the long words above are their tooltips). */
    pauseButton: common.pause,
    resumeButton: common.resume,
    now: cPreview.crop.now,
    finished: common.done,
    /** The accessible name of the whole queue's segmented line. */
    progress: 'Хід черги',
    maintenance: 'Обслуговування',
    cancelRequest: 'Зняти запит',
    /** The tooltips of − and + on a queued request's row. */
    lessFrames: cParamsPanel.fewer,
    moreFrames: cParamsPanel.more,
    /** The accessible name of the row's frames field. */
    framesInRequest: 'Кадрів у запиті',
    /** The label of an assistant call that has none, by its kind (the frame and the model reuse the shared names). */
    promptCall: 'Промт',
    /** «3 помилки»: a turn's errors. */
    errors: (n: number): string =>
      `${String(n)} ${count('uk', n, { one: 'помилка', few: 'помилки', many: 'помилок' })}`,
    /** The top block's total line: «Усього 7 з 24» (the queue holds any kind of work, so no word for what is counted). */
    total: (args: { done: number; frames: number }): string =>
      `Усього ${String(args.done)} з ${String(args.frames)}`,
  },
  /** The state word of a call to the local assistant, the popover row's second line (the waiting words are the frame's). */
  llm: {
    // Assistant status: the model is being unloaded.
    releasing: 'завершує',
    loading: 'запускає модель',
    describing: 'читає кадр',
  },
  /** The downloads popover and its icon's tooltip. */
  downloads: {
    stopped: 'Зупинено',
    /** How many parts of a split model the finished ones of a stopped download are: «2 з 5 частин». */
    setParts: (parts: number, of: number): string =>
      `${String(parts)} з ${String(of)} ${count('uk', of, { one: 'частини', few: 'частин', many: 'частин' })}`,
    /** What the speed says when the bytes of the run stand still. */
    stalled: 'стоїть',
    empty: 'Немає завантажень',
    /** «LoRA для Qwen-Image 2.1»: a LoRA and the model it was queued for. */
    loraFor: (args: { lora: string; model: string }): string => `${args.lora} для ${args.model}`,
    /** The tooltip while files download: the count of files, already in words. */
    running: (files: string): string => `Завантажується ${files}`,
    /** The tooltip's tail when the running file differs from the whole. */
    total: (percent: string): string => `усього ${percent}`,
  },
  /** The disk pill's window and the rows of the phone's menu sheet that stand for it. */
  disk: {
    /** The window's row of engine builds that are not in force: how many. */
    builds: (n: number): string =>
      `${String(n)} ${count('uk', n, { one: 'збірка', few: 'збірки', many: 'збірок' })}`,
    /** The window's row that opens the section with those builds ticked. */
    oldBuilds: 'Старі збірки та кеш рушія',
    /** The window's row of the trashes. */
    trash: project.trash,
    /** The trash row's second line: when its oldest frame went in (`day` is a day already in words). */
    oldest: (day: string): string => `найстаріший ${day}`,
    /** The window's group of the downloads: what they still need. */
    downloads: (size: string): string => `Завантаження · ще ${size}`,
    /** The downloads would leave the drive short: what stays free. */
    leaves: (size: string): string => `лишиться ${size}`,
    /** The phone sheet's Onart row: what Onart takes of the drive. */
    ofTotal: (used: string, total: string): string => `${used} з ${total}`,
    /** The phone sheet's downloads row: how many files and what they still need. */
    downloadsCount: (files: number, size: string): string => `${String(files)} · ще ${size}`,
  },
};
