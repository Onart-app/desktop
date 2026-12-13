import { common } from '../../common.ts';
import { tray } from '../../shell/tray.ts';
import { frame } from './frame.ts';
import { workspace } from './workspace.ts';

/** The Ukrainian words of `web/entities/memory`. */
export const memory = {
  /** The memory window's group of the two engines: its head and the rows' names (each row's second line is the engine's own name). */
  engines: {
    title: 'Рушії',
    /** The row of the image engine (ComfyUI). */
    diffusion: 'Дифузія',
    /** The row of the language engine (llama.cpp). */
    language: common.languageNoun,
  },
  /** The engine's panel in the memory window. */
  engine: {
    title: 'Рушій',
    start: 'Запустити',
    stopped: 'зупинений',
    starting: 'запускається',
    stopping: 'зупиняється',
    /** What the line says of an engine that is not there, by the status's reason. */
    absent: {
      notInstalled: 'не встановлений',
      installing: 'встановлюється',
      failed: 'встановлення не вдалося',
    },
    /** The refusal of a start after the install failed (the button's tooltip). */
    installFailedRefusal: 'Встановлення рушія не вдалося',
    /** The refusal of a stop while a job runs, as the toast says it. */
    jobRuns: workspace.delete.busy,
    /** The foreign files' mark: «+ 6,9GB сторонніх» (the size unknown: «+ сторонні»). */
    foreign: 'сторонніх',
    foreignUnknown: 'сторонні',
    unnamedPart: common.modelNoun,
    failedStart: 'Не вдалося запустити',
    failedStop: 'Не вдалося зупинити',
    /** «1 кадр чекає», «2 кадри чекають»: the frames an engine exit left waiting (`frames` is the counted noun). */
    waiting: (n: number, frames: string): string =>
      `${String(n)} ${frames} ${n === 1 ? 'чекає' : 'чекають'}`,
    /** How the engine's exit is told, by what ended it. */
    exit: {
      cuda: 'зупинився після помилки CUDA',
      crash: 'зупинився після збою',
      stop: 'зупинено',
    },
    /** The exit with the engine named: «Рушій зупинився після помилки CUDA». */
    exitNamed: (reason: string): string => `Рушій ${reason}`,
  },
  /** What a residency state is called, in a tooltip's history of transitions and on a row. */
  state: {
    absent: 'не в памʼяті',
    waiting: 'чекає черги',
    loading: 'завантажується',
    loaded: 'у памʼяті',
    offloading: 'переходить у RAM',
    unloading: 'вивантажується',
    failed: frame.job.failure.failed,
  },
  /** A part that is in use says it works. */
  working: 'працює',
  /** The refusal of a load for lack of room: VRAM or RAM. */
  noRoom: 'Немає місця у VRAM',
  noRam: 'Бракує RAM',
  /** What an act says when the studio did not take it, and the small refusals. */
  acts: {
    busy: 'Модель зайнята: дочекайся кінця роботи',
    nothingToCancel: 'Нема що зупиняти',
    lost: 'Бекенд не відповів: спробуй ще раз',
    auto: 'Автоматично',
    manual: 'Вручну',
    notSaved: workspace.look.notSaved,
    cancelFailed: 'Не вдалося скасувати: спробуй ще раз',
    /** A flip of a group's auto-load switch: «Генерація зображень: автозавантаження» (`title` is the group). */
    autoLoad: (title: string, on: boolean): string =>
      `${title}: ${on ? 'автозавантаження' : 'без автозавантаження'}`,
  },
  /** A failed row's cause and its way out. */
  failure: {
    unanswered: 'без відповіді',
    lowMemory: frame.job.failure.outOfMemory,
    cuda: frame.job.failure.cuda,
    engine: frame.job.failure.engineFailed,
    models: common.models,
  },
  /** Why a load cannot run. */
  fit: {
    noRoom: 'Недостатньо памʼяті: спершу звільни памʼять',
    vram: 'Не вміщається у VRAM',
    ram: 'Не вміщається у RAM',
    freeRam: 'Звільни RAM: вивантаж щось інше',
  },
  /** The card a memory ring opens: who takes the memory, as the bar's legend and a table of programs. */
  card: {
    /** The ring's accessible name: how much of that memory is in use. */
    inUse: (label: string, percent: number): string => `${label}: зайнято ${String(percent)} %`,
    /** The bar's middle part: every program but Onart. */
    othersPart: 'Інші програми',
    /** A RAM row: used memory that no program holds in its own set (system pools, cache, drivers, mapped files). */
    noProgram: 'Поза програмами',
    /** How many processes of one program a row sums: «×24». */
    times: (count: number): string => `×${String(count)}`,
    /** The card's foot: how many processes take this memory (the Shift keycap beside it lists them all). */
    allProcesses: (count: number): string => `Усі процеси: ${String(count)}`,
    /** The phone's foot while every process shows: a tap folds the table back to the biggest. */
    biggest: 'Найбільші',
    /** A process's id after its name in the table of every process. */
    pid: (pid: number): string => `PID ${String(pid)}`,
  },
  /** Who holds the memory (a refused load's tip); sizes arrive written. */
  holders: {
    /** A refused load's tip: who holds the VRAM. */
    holds: (who: string): string => `Тримає ${who}`,
    holdsLlm: (size: string): string => `Тримає асистент ≈ ${size}`,
    /** The first process and how many more: «chrome.exe, ще 2». */
    andMore: (first: string, more: number): string => `${first}, ще ${String(more)}`,
  },
  /** The words of a row of a part: its cause, its facts and its state. */
  row: {
    /** The words of a cause in a tooltip. */
    causes: {
      auto: 'автоматично',
      room: 'звільнено місце',
      pressure: 'інші програми',
      idle: 'простій',
      recovery: 'відновлення',
      settings: 'змінено налаштування',
      // Why a model moved: the user's chosen place (VRAM, RAM, CPU) was restored after a change.
      restore: 'на обране місце',
      switch: 'зміна моделі',
      pause: frame.job.state.paused,
    },
    /** A cause that an agent made, named by it. */
    agent: 'агент',
    agentNamed: (name: string): string => `агент ${name}`,
    unchosen: 'не обрана',
    neededByQueue: 'потрібна для черги',
    outOfMemory: 'поза памʼяттю',
    returnsWithCall: 'повернеться з викликом',
    lacksRam: 'бракує RAM',
    noRoomHere: 'немає місця у VRAM',
    needs: (need: string, free: string): string => `треба ${need} | вільно ${free}`,
    needsApprox: (need: string, free: string): string => `треба ≈ ${need} | вільно ${free}`,
    start: frame.job.state.starting,
    diskRead: 'читає з диска',
    toVram: 'переходить у VRAM',
    /** A load's clock: «12s з ≈ 30s» (`expected` the disk read's expectation). */
    elapsedOf: (elapsed: string, expected: string): string => `${elapsed} з ≈ ${expected}`,
    inVram: (size: string): string => `У VRAM — ${size}`,
    inRam: (size: string): string => `У RAM — ${size}`,
    placeRamApprox: '≈ у RAM',
    placeRam: tray.place.ram,
    placeVram: tray.place.vram,
    reads: 'читає зображення',
    writes: 'пише промт',
    helperFailed: 'не запустився',
    partFailed: 'не завантажилось',
  },
  /** The pill's words and the hints of the buttons that load. */
  view: {
    loadFailed: 'Не завантажилось',
    loading: 'Завантажую…',
    partial: 'Частково',
    notLoaded: 'Не завантажено',
    processing: 'Обробка',
    /** The idle countdown: «піде у RAM о 14:52». */
    idleRam: (clock: string): string => `піде у RAM о ${clock}`,
    idleOut: (clock: string): string => `піде з памʼяті о ${clock}`,
    // Heading of the memory panel's group of non-main models (text encoders, VAE, upscalers, cut-out).
    extraModels: 'Додаткові моделі',
    modelLoading: 'Модель завантажується',
    modelNotLoaded: 'Модель не завантажена в памʼять',
    downloading: (percent: string): string => `завантажується ${percent}`,
    helperLoading: 'Асистент завантажується',
    helperNotLoaded: 'Асистент не завантажений у памʼять',
    helperStale: (name: string): string => `Асистент: ${name} | вибрано іншу`,
  },
  /** The toast of a load the memory has no room for. */
  offer: {
    noRoomFor: 'Бракує памʼяті для моделі',
    window: 'Памʼять',
    failedBecause: (cause: string): string => `Не завантажилось: ${cause}`,
    // Toast of a frame that waits for VRAM no wait will free: other programs or the model itself hold it; the way out follows.
    frameNoFit: `Кадр не вміщається у VRAM: закрий інші програми на відеокарті або постав моделі місце «${workspace.look.icons.cpu}»`,
  },
  /** The place buttons of a row and the chips. */
  place: {
    auto: common.auto,
    processor: workspace.look.icons.cpu,
    gpu: workspace.look.icons.gpu,
    // Tooltip: where the model is loaded (memory placement: Auto, GPU, CPU); not a folder location.
    is: (place: string): string => `Місце: ${place}`,
    restart: 'Перезавантажити',
    loadingNow: 'іде завантаження',
    assistantWrites: 'асистент пише',
    jobRuns: 'іде генерація',
  },
};
