import { common } from '../../common.ts';
import { memory } from '../entities/memory.ts';
import { storage } from '../entities/storage.ts';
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
  /** The first-run window: each screen's name in the strip, its heading and the line under it, the models screen's rows and the footer's buttons. */
  firstRun: {
    steps: {
      engine: {
        name: memory.engine.title,
        title: 'Підготуймо цей ПК',
        line: 'Два рушії працюють на вашій відеокарті; ставляться один раз.',
      },
      models: {
        name: common.models,
        title: 'Перші моделі',
        line: 'Одна малює, друга допомагає з промтами; усі частини разом.',
      },
      agents: {
        name: 'Агенти',
        title: 'Підключіть агентів',
        line: 'Claude Code чи інший агент зможе генерувати в Onart.',
      },
    },
    /** The two starter rows of the models screen: what each is, in short facts, what stands in the place of one this PC cannot run, and how a download is told. */
    starter: {
      imageFacts: ['Зображення', 'з VAE і текстовим енкодером'],
      assistantFacts: ['Асистент', 'допомагає з промтами'],
      installed: common.installed,
      /** The tooltip of the image row when the catalog's own pick cannot run on this PC and another model that can stands in its place. */
      replaced:
        'Модель за замовчуванням не запуститься на цьому ПК, тому запропоновано ту, що запуститься',
      /** The line under a row while it downloads: the part being fetched, when the studio tells it. */
      downloading: (part: string | null): string =>
        part === null ? 'Завантаження' : `Завантаження: ${part}`,
    },
    next: 'Далі',
    /** The footer's button on the last screen that ends the window. */
    done: cTopBar.queue.finished,
    dismiss: 'Не показувати',
    /** The strip of the first run's steps, read aloud as one line: the step he is on, how many there are and its name. */
    stepOf: (at: number, total: number, name: string): string =>
      `крок ${String(at)} з ${String(total)}: ${name}`,
  },
};
