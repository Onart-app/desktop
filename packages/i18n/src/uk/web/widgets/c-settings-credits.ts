import { cGallery } from './c-gallery.ts';
import { project } from '../entities/project.ts';

/** The Ukrainian words of `web/widgets/c-settings-credits`: the thanks page — what each project gives, the group heads and the package list. */
export const cSettingsCredits = {
  /** The first block: what Onart is. */
  about:
    'Студія зображень: моделі працюють на вашій відеокарті або на підключеному сервері, а агенти керують нею так само, як ви.',
  /** What each thanked project gives Onart, one short line. */
  gives: {
    comfy: 'Рушій, що запускає моделі зображень на відеокарті',
    llama: 'Запускає мовні моделі асистента',
    huggingface: 'LoRA, мовні моделі асистента й файли моделей',
    templates: 'Шаблони, з яких зібрано каталог моделей зображень',
    openmodeldb: 'Перелік моделей збільшення й відновлення',
    // Credit line: what the GitHub releases provide (files of the helper models).
    github: 'Файли допоміжних моделей',
  },
  /** The heads of the groups; the first reads the product's name after it. */
  groups: {
    thanks: (product: string): string => `Проєкти, на яких стоїть ${product}`,
    catalogs: 'Каталоги моделей',
    technologies: 'Технології',
  },
  /** The closed list of third-party packages: its head with the count, the filter's placeholder, a count of the matches and the empty and failed lines. */
  packages: {
    head: (count: number): string => `Усі пакети (${String(count)})`,
    filter: 'Назва або ліцензія',
    matches: (shown: number, total: number): string => `${String(shown)} з ${String(total)}`,
    none: cGallery.empty.found,
    unavailable: 'Список пакетів недоступний',
    /** The wait line while the list loads. */
    wait: project.loading,
  },
};
