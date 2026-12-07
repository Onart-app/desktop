import { common } from '../../common.ts';
import { workspace } from '../entities/workspace.ts';
import { hubWords } from '../shared/lib/hub-words.ts';

/** The Ukrainian words of `web/widgets/c-settings-cloud`: the assistant's connection card (address, key, temperature). */
export const cSettingsCloud = {
  /** The page's button that checks the connection. */
  connect: 'Підключитися',
  /** The address field: its label (the same word as the server icon's name), the refusal and the toasts and history row of a change. */
  server: workspace.look.icons.server,
  badAddress: 'Невірна адреса',
  urlChanged: 'Адресу сервера змінено',
  urlNotSaved: 'Адресу не збережено',
  /** The key field: its label, what its placeholder says and the toasts. */
  apiKey: 'Ключ API',
  keySet: 'задано',
  keyNone: workspace.look.noIcons,
  forgetKey: 'Забути ключ',
  keyReplaced: 'Ключ замінено',
  keyNotSaved: 'Ключ не збережено',
  keyDropped: 'Ключ забрано',
  keyNotDropped: 'Ключ не забрано',
  keyNotRestored: 'Ключ не відновлено',
  /** The temperature's history row, and the refusal of any slider the server reported (the labels are the model card's own). */
  temperatureChanged: 'Температуру змінено',
  knobNotSaved: workspace.look.notSaved,
  /** The image models' block: its head, and the one switch of every provider that lets agents order frames at the user's expense. */
  imageModels: 'Моделі зображень',
  agentsSpend: 'Витрати агентів',
  agentsSpendNote: 'Агенти можуть замовляти кадри за ваш рахунок',
  /** The monthly spending limit of the cloud models: the field's label (the sum is in dollars), its empty look, the note on its label line and the refusal of a typed text that is no sum. */
  monthlyLimit: 'Місячний ліміт, $',
  noLimit: 'без ліміту',
  limitNote: 'Кадр понад ліміт не створюється',
  limitRefused: 'Введіть суму більше нуля',
  limitNotSaved: 'Ліміт не збережено',
  /** The toast of a connected type that was picked but not stored as the one whose models the «Модель» menu lists. */
  activeNotSaved: 'Сервіс не збережено',
  /** A provider's row by its id: the one line under its name (what it is), and the tooltip of its name (what it brings). */
  providerNotes: {
    fal: 'Хмарний сервіс моделей зображень: оплата за кожен кадр з вашого рахунку fal',
    openrouter:
      'Один ключ до багатьох моделей зображень: оплата за кожен кадр з вашого рахунку OpenRouter',
    openai: 'Моделі GPT Image від OpenAI: оплата за кожен кадр з вашого рахунку OpenAI',
    together: 'Моделі FLUX та інші на серверах Together AI: оплата за кожен кадр з вашого рахунку',
    recraft:
      'Моделі Recraft для зображень і графіки: оплата за кожен кадр з вашого рахунку Recraft',
    bfl: 'Моделі FLUX від їхнього автора: оплата за кожен кадр з вашого рахунку Black Forest Labs',
    gemini:
      'Nano Banana, моделі зображень Google: оплата за кожен кадр з вашого рахунку Gemini API',
    ideogram:
      'Ideogram 4.6: зображення з точним текстом і редагування з референсами, оплата за кожен кадр з вашого рахунку Ideogram',
    runware:
      'FLUX, Krea та інші швидкі моделі на серверах Runware: оплата за кожен кадр з вашого рахунку Runware',
    replicate:
      'FLUX, Ideogram, Recraft, Seedream і Qwen-Image на серверах Replicate: оплата за кожен кадр з вашого рахунку Replicate',
    higgsfield:
      'SOUL, Qwen Image, Ideogram, Recraft, Grok Imagine і Z-Image на серверах Higgsfield: оплата за кожен кадр з вашого рахунку Higgsfield',
    'openai-compatible':
      'Будь-який сервіс, що говорить мовою OpenAI для зображень: за його адресою і вашим ключем',
  },
  providerTips: {
    fal: 'Моделі fal.ai стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з вашого рахунку fal; ціна видна на кнопці до запуску.',
    openrouter:
      'Моделі зображень OpenRouter стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з вашого рахунку OpenRouter; ціна видна на кнопці до запуску.',
    openai:
      'Моделі OpenAI стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з вашого рахунку OpenAI; ціна видна на кнопці до запуску, де OpenAI її публікує.',
    together:
      'Моделі Together AI стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з вашого рахунку Together; ціна видна на кнопці до запуску, де Together її публікує.',
    recraft:
      'Моделі Recraft стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з вашого рахунку Recraft; ціна видна на кнопці до запуску.',
    bfl: 'Моделі FLUX стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з вашого рахунку Black Forest Labs; ціна видна на кнопці до запуску, де Black Forest Labs її публікує.',
    gemini:
      'Моделі Nano Banana стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з вашого рахунку Gemini API; ціна видна на кнопці до запуску, де Google її публікує.',
    ideogram:
      'Моделі Ideogram стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з вашого рахунку Ideogram; ціна видна на кнопці до запуску, а перед кожним кадром Ideogram називає ціну ще раз, і лише тоді кадр іде в оплату.',
    runware:
      'Моделі Runware стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з вашого рахунку Runware; ціна видна на кнопці до запуску, як Runware вказує її для розміру картинки. Для кадру з референсами ціни немає: Runware її не вказує.',
    replicate:
      'Офіційні моделі зображень Replicate стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з вашого рахунку Replicate; ціна видна на кнопці до запуску, як її вказує сторінка моделі для одного зображення. Вставте API-токен зі свого рахунку Replicate.',
    higgsfield:
      'Моделі зображень Higgsfield стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з вашого рахунку Higgsfield; перед кожним кадром Higgsfield називає його ціну, і лише тоді кадр іде в оплату, тож на кнопці до запуску ціни немає. Вставте ключ одним рядком: ідентифікатор ключа, двокрапка, секрет.',
  },
  /** The connection-type selector of the image models' block: its name (the trigger's tooltip), the cell's one line over the chosen type's name, a type's short fact in the menu's row (right), and the menu row of a type that is connected already. */
  connectionType: 'Тип підключення',
  chooseProvider: 'Провайдер',
  providerMetas: {
    fal: '1000+ моделей',
    openrouter: '60+ моделей зображень',
    openai: 'GPT Image',
    together: 'FLUX та інші',
    recraft: 'Recraft V4',
    bfl: 'FLUX',
    gemini: 'Nano Banana',
    ideogram: 'Ideogram 4.6',
    runware: 'FLUX, Krea та інші',
    replicate: 'FLUX, Ideogram, Seedream',
    higgsfield: 'SOUL, Qwen Image, Z-Image',
    'openai-compatible': 'за адресою',
  },
  connected: 'Підключено',
  /** The protocol's row: the address and the check's button, the refusals of the check, and a stored connection's row (its count of models). */
  address: common.address,
  addressExample: 'https://api.example.com/v1',
  check: common.check,
  serviceUnreachable: 'Сервіс не відповідає',
  serviceTimeout: 'Сервіс не відповів вчасно',
  serviceRedirects: 'Сервіс переадресовує на іншу адресу: впишіть її',
  connectionNotSaved: 'Підключення не збережено',
  modelsCount: (n: number): string => `Моделі: ${String(n)}`,
  /** A connection's page: the models' head, their states, «Ще N», the name field for a model the list lacks and its «Додати», and the toasts. */
  models: common.models,
  modelsAsked: 'Запитую моделі…',
  modelsNotRead: 'Моделі не прочитано',
  searchModels: common.findModel,
  moreModels: (n: number): string => `Ще ${String(n)}`,
  modelName: 'Назва моделі',
  modelNameAbsent: 'Немає в списку? Впишіть назву',
  modelNameExample: 'gpt-image-1',
  addModel: 'Додати',
  modelsNotSaved: 'Моделі не збережено',
  connectionNotRemoved: 'Підключення не видалено',
  /** A connected service's row: what its key state says, the remove act's tooltip. */
  keyIsSet: 'Ключ задано',
  removeConnection: 'Видалити підключення',
  /** The link on a provider's key cell that opens the provider's own page where a key is made. */
  getKey: 'Де взяти ключ',
  /** What a provider's key cell says when its host refused the typed key. */
  keyRefused: hubWords.keys.civitai.refused,
  /** The status tooltip once connected: where the helper is chosen next. */
  nextOtherServer: 'Далі: «Інший сервер» у меню «Асистент» панелі',
  nextPickModel: 'Далі: оберіть модель у меню «Асистент» панелі',
};
