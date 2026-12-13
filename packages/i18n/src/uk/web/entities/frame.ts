import { common } from '../../common.ts';

/** «Збільшити»: the word that names an upscale, alone and in a helper row. */
const upscale = 'Збільшити';
/** «модель не в памʼяті»: where a job stands when its model is not held, and why one failed. */
const modelNotInMemory = 'модель не в памʼяті';

/** The Ukrainian words of `web/entities/frame`: a frame's parameters, its jobs, its versions and what a submit says. */
export const frame = {
  /** The words the viewer's rows and the tile's hint share for a run's parameters. */
  params: {
    size: 'Розмір',
    steps: 'Кроки',
    cfg: 'Сила промту',
    seed: 'Сид',
    /** The steps row of a frame whose remaining steps were skipped: «12 з 25» (made with 12 of the 25 asked). */
    stepsDone: (done: number, total: number): string => `${String(done)} з ${String(total)}`,
  },
  /** The trash's words for a frame whose collection was deleted: «з видаленої колекції Банер» (the name, when it is known). */
  fromDeletedCollection: (name: string | undefined): string =>
    `з видаленої колекції${name === undefined ? '' : ` ${name}`}`,
  /** The name of an agent as the author of a turn. */
  agent: 'Агент',
  /** The size of an upscale by a long side: «до 3000». */
  upTo: (side: number): string => `до ${String(side)}`,
  /** The words of a job: what takes it off the queue, the names of the procedures, where it stands and why it failed. */
  job: {
    cancel: 'Зняти кадр',
    /** What ends a running frame early and finishes it from the steps done so far: the tile's button, the queue row's and the menu's row. */
    skip: 'Пропустити решту кроків',
    failed: 'Не вдалося виконати',
    /** What a helper call waits for while the queue is paused. */
    helperPaused: 'чекає: пауза',
    procedure: {
      upscale2048: 'Збільшити до 2048',
      upscale,
      cutout: 'Вирізати фон',
      restore: 'Очистити кадр',
      whiten: 'Вибілити фон',
    },
    state: {
      modelLoading: 'модель завантажується',
      modelNotInMemory,
      paused: 'пауза',
      waitingGpu: 'чекає GPU',
      // A frame that waits for VRAM no wait will free (other programs hold it): its toast says the way out.
      noFit: 'не вміщається у VRAM',
      queued: 'у черзі',
      waitingEngine: 'чекає рушія',
      starting: 'запуск',
      generating: 'генерую',
      waitingModel: 'чекає модель',
    },
    /** What a running procedure's job says in place of «генерую»: its own act, by the procedure. */
    acting: {
      upscale: 'збільшую',
      cutout: 'вирізаю фон',
      restore: 'очищаю кадр',
      whiten: 'вибілюю фон',
    },
    failure: {
      engineUnavailable: 'рушій недоступний',
      gpuBusy: 'GPU зайнятий',
      modelNotLoaded: modelNotInMemory,
      unsupportedByModel: 'модель це не вміє',
      // Failure tag of a frame tile: the user removed the job from the queue.
      cancelled: 'знято',
      outOfMemory: 'мало памʼяті',
      cuda: 'помилка CUDA',
      /** One step ran for `took` (a formatted duration) with no word from the engine, which still listed it: the frame may be too large for the card. */
      stalled: (took: string): string =>
        `один крок тривав ${took} без відповіді рушія: кадр, можливо, завеликий для памʼяті відеокарти`,
      failed: 'збій',
      engineFailed: 'збій рушія',
    },
  },
  /** What a submit says and the names of the acts that submit work. */
  submit: {
    rerun: 'Повторна генерація',
    upscale2048: 'Збільшення до 2048',
    whiten: 'Вибілювання фону',
    // Toast: the studio adjusted the settings to what the chosen model accepts.
    bent: 'Параметри підлаштовано під модель',
    /** The files the engine reads itself while the job runs: one, or several. */
    ownReads: (files: readonly string[]): string =>
      files.length === 1
        ? `Файл ${files[0] ?? ''} рушій читає сам під час задачі: у памʼяті його не видно`
        : `Файли ${files.join(', ')} рушій читає сам під час задачі: у памʼяті їх не видно`,
  },
  /** The card's history: what made a version, which one is main, what a press does and what a deleted version is. */
  version: {
    whiteBackground: 'Білий фон',
    main: 'Основна',
    makeMain: 'Зробити основною',
    trashed: 'У кошику',
    purged: 'Видалено',
    working: 'Створюється',
    queued: common.queued,
    compare: 'Порівняти з відкритою',
    compareWorking: 'Порівняти можна, коли версія буде готова',
    remove: 'Видалити версію',
    removed: 'Версію у кошику',
    discarded: 'Версію видалено',
    madeMain: 'Версію зроблено основною',
    makeFailed: 'Не вдалося зробити основною',
    detach: 'Відокремити',
    detachHint: 'Зробити окремим зображенням',
    detached: 'Версію відокремлено',
    detachFailed: 'Не вдалося відокремити',
    history: 'Історія',
  },
};
