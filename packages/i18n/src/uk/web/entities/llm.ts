import { common } from '../../common.ts';
import { frame } from './frame.ts';
import { memory } from './memory.ts';
import { modelFiles } from './model-files.ts';

/** The Ukrainian words of `web/entities/llm`. */
export const llm = {
  /** What the check line under the address says: the studio's own words for the other server's answer. */
  checkLine: {
    noConnection: 'Немає зʼєднання',
    /** The one model the server lists, which the helper takes by itself. */
    only: (id: string): string => `Зʼєднано: ${id}`,
    /** `models` as the count of models written (`3 моделі`). */
    listed: (models: string): string => `Зʼєднано, ${models}`,
  },
  /** Why a start of the studio's llama-server failed, by the contract's code. */
  startFailures: {
    'out-of-memory': 'Не вистачає VRAM',
    'unknown-architecture': 'llama.cpp не знає цієї моделі',
    'broken-file': 'Файл моделі пошкоджено',
    vision: 'Не вдалося завантажити зір',
    'ports-busy': 'Порти зайняті',
    timeout: 'Не встигла запуститися',
    crashed: 'Модель зупинилася з помилкою',
    other: 'Не запустилася',
  },
  /** The facts of a refused `llm.download` or of an empty page. */
  refusals: {
    split: 'У репозиторії бракує частини файлу',
    notFound: 'Модель не знайдено',
    noDetail: common.noModel,
  },
  /** The words the catalogs (assistant, LoRA, diffusion) share: a field's name, a sort, the «all» of a select. */
  shared: {
    all: common.all,
    author: common.author,
    maker: 'Розробник',
    license: common.license,
    size: frame.params.size,
    memory: memory.offer.window,
    popular: 'Популярні',
    liked: common.liked,
    // Sort option of the catalog: newest first.
    fresh: 'Нові',
  },
  /** The filter fields of the «Асистент» catalog. */
  fields: {
    family: 'Сімейство',
    quant: 'Квант',
    context: common.context,
    vision: common.vision,
    contextAny: 'Будь-який',
    visionYes: 'Зі зором',
  },
  /** The note on a file row of a split model. */
  fileState: {
    unsupported: 'не підтримується',
  },
  /** The helper cell's list and its reason lines. */
  helperCell: {
    noModels: common.noModels,
    checking: 'Перевіряється…',
    serverListsNone: 'Сервер не віддав моделей',
    noServerConnection: 'Немає зʼєднання з сервером',
    /** The assistant's cell and its square while no assistant was ever picked and no server answers. */
    notSetUp: 'Асистент не налаштовано',
    /** `assistant` is the helper's name (the shared word), `why` the lower-cased reason. */
    failed: (assistant: string): string => `${assistant} не запустився`,
    failedWhy: (assistant: string, why: string): string => `${assistant} не запустився: ${why}`,
  },
  /** The toasts of picking the helper. */
  helperChoice: {
    notChanged: 'Модель не змінено',
    picked: (name: string): string => `Асистент: ${name}`,
    external: 'Асистент: інший сервер',
    studio: 'Асистент: модель студії',
  },
  /** The marks and facts of the hub list and the page. */
  hub: {
    notAssistant: {
      embedding: 'Не асистент: ембединги',
      speech: 'Не асистент: голос',
    },
    /** The hover of the engine mark: `mark` is the shared «Потрібне оновлення рушія». */
    needsEngine: (mark: string): string =>
      `${mark}: архітектура новіша за рушій: модель завантажиться після його оновлення`,
    /** The hover of the no-chat mark: `word` is the «Не асистент: …» word. */
    noChat: (word: string): string => `${word}. модель не веде розмову: Асистентом її не обрати`,
    contextUpTo: (context: string): string => `до ${context} контексту`,
    vision: 'зір',
  },
  /** The installed list: state words, marks and the status line. */
  installed: {
    state: {
      failed: 'не запустилася',
      starting: memory.engine.starting,
      waiting: frame.job.state.waitingGpu,
    },
    broken: modelFiles.state.damaged,
    changed: 'змінено',
    noEngine: common.noLlamaCpp,
    fromHub: 'з Hugging Face',
  },
  /** The sampling sliders of the «Параметри» tab. */
  params: {
    temperature: common.temperature,
    repeats: 'Повтори',
    recommendedGeneral: 'Рекомендовані — загальні',
    recommendedFor: (family: string): string => `Рекомендовані для ${family}`,
  },
  /** The tags of a repo's card and their hovers. */
  row: {
    params: (value: string): string => `Параметри: ${value}`,
    author: (name: string): string => `Автор: ${name}`,
    contextHint: (context: string): string => `Контекст: до ${context}`,
    quants: (count: string): string => `Кванти: ${count}`,
    quant: (name: string): string => `Квант: ${name}`,
    architecture: (name: string): string => `Архітектура: ${name}`,
    seesImages: 'Бачить зображення',
    paramsChanged: (context: string): string =>
      `Параметри: ${context} контексту, інші значення змінено`,
    unreadable: 'Пошкоджено: заголовок файлу не прочитано',
  },
};
