import { common } from '../../common.ts';
import { installer } from '../../installer.ts';
import { noticePage } from '../../shell/notice-page.ts';
import { downloads } from '../entities/downloads.ts';
import { frame } from '../entities/frame.ts';
import { storage } from '../entities/storage.ts';
import { cParamsPanel } from '../widgets/c-params-panel.ts';
import { cTopBar } from '../widgets/c-top-bar.ts';

/** The Ukrainian words of `web/pages/p-settings`: the page's name, the sections' names it owns and the first-run window. */
export const pSettings = {
  /** The page's name: the dialog, and the phone's bar before a section is chosen. */
  title: common.settings,
  /** The names of the sections this page lists itself (the others come from the shared section names). */
  sections: {
    app: 'Застосунок',
    network: 'Мережа',
    prompts: 'Промти',
    /** The section of what takes the disk and what to free. */
    disk: storage.title,
    // Section of thanks and licences to the projects the studio builds on (acknowledgements, not money).
    credits: 'Подяки',
  },
  /** The first-run window: each screen's name in the strip, its heading and the line under it, the first screen's parts and the footer's buttons. */
  firstRun: {
    steps: {
      local: {
        name: 'На цьому ПК',
        title: 'Генерація на цьому ПК',
        line: 'Два рушії й дві перші моделі ставляться один раз.',
      },
      servers: {
        name: cParamsPanel.modelFilter.servers,
        title: 'Генерація на серверах',
        line: 'Кожен сервер підключається окремо, за вашим ключем.',
      },
      agents: {
        name: 'Агенти',
        title: 'Підключіть агентів',
        line: 'Claude Code чи інший агент зможе генерувати в Onart.',
      },
    },
    /** The names of the two engines the first screen lists (the models are named by their catalogs). */
    engineNames: { comfy: noticePage.leftoverNames.engine, llama: downloads.llamaBuild },
    /** What each part of the first screen is, the second line of its row. */
    parts: {
      comfy: 'Рушій для зображень',
      llama: 'Рушій для асистента',
      image: 'Перша модель для зображень',
      assistant: 'Асистент для промтів',
    },
    /** The line under a running part: the part being fetched, when the studio tells it. */
    starter: {
      downloading: (part: string | null): string =>
        part === null ? 'Завантаження' : `Завантаження: ${part}`,
    },
    /** The button that starts every missing part, with the sum of what it fetches. */
    install: (size: string): string => `Встановити · ${size}`,
    /** A running part's figure: what is fetched of what is to be. */
    of: (done: string, all: string): string => `${done} з ${all}`,
    /** The alert word of a card the fit rule says does not fit: the memory the smallest model needs of it. */
    noFit: (size: string): string => `Інтегрована відеокарта: потрібна NVIDIA з ${size} або більше`,
    /** The first row of the first screen: where the engines and the models go (the one folder the installer asked), and why that folder is refused. */
    folder: {
      name: installer.folders.heavy,
      /** A drive too small for what the install fetches: what it needs (the room stands at the row's end). */
      noRoom: (need: string): string => `Не вистачає місця: потрібно ${need}`,
      readOnly: 'Не можу писати в цю теку',
      tooLong: 'Шлях задовгий для рушія: обери коротший',
      /** Why the folder cannot be changed now: a part is on its way into it, or one is installed there. */
      busy: 'Іде встановлення в цю теку',
      holds: 'Тут уже встановлене: перенести можна в налаштуваннях, «Застосунок»',
    },
    /** The servers screen: the line under each group's name. */
    imagesLine: 'Малюють кадри: сервіс за вашим ключем',
    assistantLine: 'Асистент для промтів: сервер з API OpenAI',
    /** A key sent and not yet answered. */
    checking: 'Перевіряю ключ',
    /** The agents screen: the label of the agent's cell. */
    agent: frame.agent,
    next: 'Далі',
    /** The way on of a screen whose job is not started: the step is left and nothing is installed or connected. */
    skip: 'Пропустити крок',
    /** The footer's button on the last screen that ends the window. */
    done: cTopBar.queue.finished,
    dismiss: 'Не показувати',
    /** The window's own name: the title of its row in «Застосунок», where the status stands under it. */
    name: 'Перше налаштування',
    /** The status under that name: how the window stands in this browser. */
    status: {
      /** Finished to its last screen. */
      done: 'пройдено',
      /** Closed for good before its last screen. */
      skipped: 'пропущено',
      /** Not opened yet, or closed for now. */
      pending: 'ще не пройдено',
    },
  },
};
