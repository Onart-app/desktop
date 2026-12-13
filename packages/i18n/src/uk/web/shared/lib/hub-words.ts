import { count } from '../../../../plural.ts';
import { frameActions } from '../../features/frame-actions.ts';

/** What Hugging Face's rate limit reads as: a fact about the moment, not a failure. */
const rateLimited = 'Hugging Face обмежив запити';
/** A download Hugging Face refused for this account although a token is stored. */
const denied = 'Hugging Face не дав доступу';
const busy = 'Стару версію зараз використовують';
const hfLock = 'Потрібен токен Hugging Face';

/** The Ukrainian words of `web/shared/lib/hub-words`: the words both Hugging Face catalogs say the same way. */
export const hubWords = {
  rateLimited,
  denied,
  /** What a model's row says when none of its quants is the studio's pick for this PC. */
  pickQuant: 'Обери квант',
  /** The fact of a list that is a wide search over all of Hugging Face. */
  wideSearch: 'Пошук на Hugging Face',
  /** The count line of a list under «Лише встановлені»: how many of all the list holds, the noun in the form the whole takes («5 з 90 моделей»). */
  countOf: (n: number, whole: number, noun: (k: number) => string): string =>
    `${String(n)} з ${String(whole)} ${noun(whole)}`,
  /** The fact of a catalog shown from its last answer while the network is out. */
  noNetwork: 'Без мережі',
  /** The fact of a file that is here because the user placed it. */
  placedByHand: 'покладено вручну',
  /** The tooltip of the hand after a file's name: he placed the file himself. */
  handTag: 'Покладено вручну',
  /** The tooltip of the shared mark after a file's name, and the line of the ask before deleting it: the other installed models that need the file (`labels`, joined). */
  alsoUsedBy: (labels: string): string => `Також використовують: ${labels}`,
  /** The word of the mark on a file that other installed models need too. */
  sharedMark: 'спільний',
  /** The tooltip of the row's icon that shows the file in Explorer. */
  revealFile: frameActions.rows.reveal,
  /** The tooltip of the engine mark: the model's architecture is newer than the engine. */
  needsEngineMark: 'Потрібне оновлення рушія',
  /** The tag of an image-to-image LoRA and of an image model's editing mode. */
  editTag: 'правка',
  recommendedModel: 'Рекомендує студія',
  verifiedAuthor: 'Перевірений автор',
  recommendedFile: 'Рекомендований',
  /** What a file's size on a file line says on hover. */
  diskSizeHint: 'Місце на диску',
  downloadedFiles: 'Завантажені',
  recommendedSort: 'Рекомендовані',
  /** The button that opens a licence's page. */
  readLicense: 'Читати',
  /** The licence line that closes a model's page, when the repo names no licence. */
  noLicense: 'Ліцензії немає',
  /** The row «Ключі джерел» of «Застосунок» and the title of its page. */
  sourceKeysTitle: 'Ключі джерел',
  /** What the row says while no key is stored. */
  noKeysStored: 'Не додано',
  /** How many rows the filters keep out of the list. */
  hidden: (rows: string): string => `приховано ${rows}`,
  /** «список від 12:05»: the moment of the last answer, shown while the network is out. */
  listFrom: (when: string): string => `список від ${when}`,
  /** «оновлено о 14:20» (today) and «оновлено 3 жовт.» (another day). */
  updatedToday: (clock: string): string => `оновлено о ${clock}`,
  updatedOn: (day: string): string => `оновлено ${day}`,
  /** «до 14:25»: when a rate limit lifts. */
  until: (when: string): string => `до ${when}`,
  updateFailed: 'Не вдалося оновити: спробуй ще раз',
  /** «120 вподобань»; `shown` is the figure as written («4,1 тис.»), a thousand and more takes the plural of many. */
  likes: (n: number, shown: string): string =>
    `${shown} ${count('uk', n >= 1000 ? 5 : n, { one: 'вподобання', few: 'вподобання', many: 'вподобань' })}`,
  downloads: (n: number, shown: string): string =>
    `${shown} ${count('uk', n >= 1000 ? 5 : n, { one: 'завантаження', few: 'завантаження', many: 'завантажень' })}`,
  /** «Дата релізу: 3 жовтня 2026 р.». */
  releaseHint: (date: string): string => `Дата релізу: ${date}`,
  /** The words of a failed file, by the downloader's `reason` slug. */
  failure: {
    'low-disk': 'Бракує місця на диску: звільни місце й спробуй знову',
    // Download failure: the source server (Hugging Face or Civitai) refused the request.
    http: 'Сервер відмовив: спробуй пізніше',
    network: 'Зʼєднання обірвалося: спробуй знову',
    integrity: 'Файл не пройшов перевірку: завантаж його знову',
    io: 'Не вдалося записати файл на диск: перевір диск і спробуй знову',
    exists: 'Файл із такою назвою вже є',
    denied,
    outdated: 'Стару версію не можна замінити',
    busy,
  } as Readonly<Record<string, string>>,
  /** Why a download of any catalog was refused, by the typed `details.reason`. */
  refusals: {
    'low-disk': 'Не вистачає місця: звільни місце на диску',
    'no-model-root': 'Тека моделей не задана: задай її в налаштуваннях',
    path: 'Незвичний шлях файлу',
    offline: 'Немає мережі: перевір зʼєднання й спробуй знову',
    'rate-limited': rateLimited,
    outdated: 'На диску інша версія',
    busy,
    gated: hfLock,
    denied,
    stopping: 'Студія зупиняється',
  },
  /** The words of each source that takes a key or a token. */
  keys: {
    huggingface: {
      /** The tooltip of a download locked for want of the key. */
      lock: hfLock,
      /** The row by a page's download. */
      need: 'Щоб завантажити, потрібен токен Hugging Face',
      /** The link where a key is made. */
      make: 'Створити токен',
      /** The button that opens the keys page at the cell. */
      add: 'Додати токен',
      /** The cell's title on the keys page. */
      cell: 'Токен Hugging Face',
      /** What the cell says when the source refuses the typed key. */
      refused: 'Токен не підійшов',
    },
    civitai: {
      lock: 'Потрібен ключ Civitai',
      need: 'Моделі можуть не завантажуватися, доки ти не додаси власний ключ Civitai',
      make: 'Створити ключ',
      add: 'Додати ключ',
      cell: 'Ключ Civitai',
      refused: 'Ключ не підійшов',
    },
  },
};
