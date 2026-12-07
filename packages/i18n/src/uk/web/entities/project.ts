import { workspace } from './workspace.ts';

/** The Ukrainian words of `web/entities/project`: the collections' list, its acts and the lines that name one. */
export const project = {
  /** The list's name and its section label while nothing is pinned. */
  collections: 'Колекції',
  pinned: 'Закріплені',
  loadFailed: 'Колекції не завантажилися',
  retry: 'Спробувати ще раз',
  /** The list's wait line. */
  loading: '…',
  favorites: 'Обране',
  /** The same word as the trash icon's name. */
  trash: workspace.look.icons['trash-2'],
  /** The name field's label of a collection row. */
  nameLabel: 'Назва колекції',
  /** The row that makes a collection, and the base of the name it gets («Нова колекція 2»). */
  newCollection: 'Нова колекція',
  /** What a collection's folder that is gone says on hover. */
  folderMissing: 'Теку не знайдено',
  /** The line that names the collection of a frame shown outside it. */
  line: (name: string): string => `Колекція: ${name}`,
  /** The acts' toasts and history rows. */
  acts: {
    added: (name: string): string => `Колекцію додано: «${name}»`,
    addFailed: 'Колекцію не створено',
    pinned: (name: string): string => `Колекцію закріплено: «${name}»`,
    unpinned: (name: string): string => `Колекцію відкріплено: «${name}»`,
    pinFailed: 'Не закріплено',
    unpinFailed: 'Не відкріплено',
    renamed: (name: string): string => `Колекцію перейменовано: «${name}»`,
    renameFailed: workspace.acts.renameFailed,
    /** A collection brought back from the trash under another name, its own being taken. */
    revived: (back: string, was: string): string =>
      `Колекцію повернено як «${back}»: «${was}» уже зайнято`,
  },
};
