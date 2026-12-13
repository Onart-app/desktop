import { common } from '../../common.ts';
import { llm } from '../entities/llm.ts';
import { workspace } from '../entities/workspace.ts';
import { hubWords } from '../shared/lib/hub-words.ts';

/** The Ukrainian words of `web/widgets/c-settings-cloud`: the servers page (the assistant's servers, the image servers, their pages). */
export const cSettingsCloud = {
  /** The two groups, named by what their servers do. */
  assistantServers: 'Сервери асистента',
  imageServers: 'Сервери зображень',
  /** A group's act that checks the server typed in its add row and keeps it when it answers. */
  connect: 'Підключити',
  /** The add row's type cell: the type of the next connection. */
  newService: 'Новий сервіс',
  /** A connection row's price fact when the service names it before each frame, and when it names none. */
  priceQuoted: 'ціна перед кожним кадром',
  noPrice: 'без ціни',
  /** A protocol connection's models: how many of the service's list are picked. */
  picked: (n: number, of: number): string => `${String(n)} з ${String(of)}`,
  /** The in-use mark's tooltip: an image service whose models stand in «Модель», the server the assistant runs on. */
  inModelMenu: 'Його моделі стоять у меню «Модель» панелі',
  inAssistant: 'Асистент працює на цьому сервері',
  /** The mark of a row whose server is being asked. */
  checking: llm.helperCell.checking,
  /** A service's page: the in-use switch and its note. */
  useInMenu: 'У меню «Модель»',
  useInMenuNote: 'Моделі цього сервісу стоять у меню «Модель» панелі',
  /** An assistant server's page: the in-use switch and its note, and the mark of the model the panel's menu took. */
  useInAssistant: 'Для асистента',
  useInAssistantNote: 'Асистент пише промти на цьому сервері',
  modelInUse: 'Обрана в меню «Асистент»',
  /** A server's address field of the first run: its label, the same word as the server icon's name. */
  server: workspace.look.icons.server,
  badAddress: 'Невірна адреса',
  /** The key field: its label, what its placeholder says and the toasts. */
  apiKey: 'Ключ API',
  keySet: 'задано',
  keyNone: workspace.look.noIcons,
  forgetKey: 'Забути ключ',
  keyReplaced: 'Ключ замінено',
  keyNotSaved: 'Ключ не збережено: спробуй ще раз',
  keyDropped: 'Ключ забрано',
  keyNotDropped: 'Ключ не забрано',
  keyNotRestored: 'Ключ не відновлено',
  /** The temperature's history row, and the refusal of any slider the server reported (the labels are the model card's own). */
  temperatureChanged: 'Температуру змінено',
  knobNotSaved: workspace.look.notSaved,
  /** The image models' block: its head, and the one switch of every provider that lets agents order frames at the user's expense. */
  imageModels: 'Моделі зображень',
  agentsSpend: 'Витрати агентів',
  agentsSpendNote: 'Агенти можуть замовляти кадри за твій рахунок',
  /** The monthly spending limit of the cloud models: the field's label (the sum is in dollars), its empty look, the note on its label line and the refusal of a typed text that is no sum. */
  monthlyLimit: 'Місячний ліміт, $',
  noLimit: 'без ліміту',
  limitNote: 'Кадр понад ліміт не створюється',
  limitRefused: 'Введи суму більше нуля',
  limitNotSaved: 'Ліміт не збережено: спробуй ще раз',
  /** The toast of a connected type that was picked but not stored as the one whose models the «Модель» menu lists. */
  activeNotSaved: 'Сервіс не збережено: спробуй ще раз',
  /** A service's tooltip on its «Де взяти ключ» link: where its models stand, how its frames are paid, what its key looks like. */
  providerTips: {
    fal: 'Моделі fal.ai стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з твого рахунку fal; ціна видна на кнопці до запуску.',
    openrouter:
      'Моделі зображень OpenRouter стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з твого рахунку OpenRouter; ціна видна на кнопці до запуску.',
    openai:
      'Моделі OpenAI стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з твого рахунку OpenAI; ціна видна на кнопці до запуску, де OpenAI її публікує.',
    together:
      'Моделі Together AI стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з твого рахунку Together; ціна видна на кнопці до запуску, де Together її публікує.',
    recraft:
      'Моделі Recraft стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з твого рахунку Recraft; ціна видна на кнопці до запуску.',
    bfl: 'Моделі FLUX стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з твого рахунку Black Forest Labs; ціна видна на кнопці до запуску, де Black Forest Labs її публікує.',
    gemini:
      'Моделі Nano Banana стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з твого рахунку Gemini API; ціна видна на кнопці до запуску, де Google її публікує.',
    ideogram:
      'Моделі Ideogram стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з твого рахунку Ideogram; ціна видна на кнопці до запуску, а перед кожним кадром Ideogram називає ціну ще раз, і лише тоді кадр іде в оплату.',
    runware:
      'Моделі Runware стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з твого рахунку Runware; ціна видна на кнопці до запуску, як Runware вказує її для розміру картинки. Для кадру з референсами ціни немає: Runware її не вказує.',
    replicate:
      'Офіційні моделі зображень Replicate стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з твого рахунку Replicate; ціна видна на кнопці до запуску, як її вказує сторінка моделі для одного зображення. Встав API-токен зі свого рахунку Replicate.',
    higgsfield:
      'Моделі зображень Higgsfield стоять у меню «Модель», у групі «Сервери». Кожен кадр оплачується з твого рахунку Higgsfield; перед кожним кадром Higgsfield називає його ціну, і лише тоді кадр іде в оплату, тож на кнопці до запуску ціни немає. Встав ключ одним рядком: ідентифікатор ключа, двокрапка, секрет.',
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
  serviceRedirects: 'Сервіс переадресовує на іншу адресу: впиши її',
  connectionNotSaved: 'Підключення не збережено: спробуй ще раз',
  /** A connection's page: the models' head, their states, «Ще N», the name field for a model the list lacks and its «Додати», and the toasts. */
  models: common.models,
  modelsAsked: 'Запитую моделі…',
  modelsNotRead: 'Моделі не прочитано',
  searchModels: common.findModel,
  moreModels: (n: number): string => `Ще ${String(n)}`,
  modelName: 'Назва моделі',
  modelNameAbsent: 'Немає в списку? Впиши назву',
  modelNameExample: 'gpt-image-1',
  addModel: 'Додати',
  modelsNotSaved: 'Моделі не збережено: спробуй ще раз',
  connectionNotRemoved: 'Підключення не видалено',
  /** A connection page's remove act. */
  removeConnection: 'Видалити підключення',
  /** The link on a provider's key cell that opens the provider's own page where a key is made. */
  getKey: 'Де взяти ключ',
  /** What a provider's key cell says when its host refused the typed key. */
  keyRefused: hubWords.keys.civitai.refused,
};
