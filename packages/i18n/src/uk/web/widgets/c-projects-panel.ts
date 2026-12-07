/** The Ukrainian words of `web/widgets/c-projects-panel`: the panel's menus, dialogs and the toasts of its acts. */
export const cProjectsPanel = {
  /** The name field's label of a selection row. */
  selectionName: 'Назва добірки',
  /** The row that opens the rest of a long list: how many are hidden. */
  moreRows: (hidden: number): string => `Ще ${String(hidden)}…`,
  /** The panel's toggle button on a phone and a narrow window. */
  toggle: { show: 'Показати колекції', hide: 'Сховати колекції' },
  /** A collection's context menu. */
  menu: {
    unpin: 'Відкріпити',
    pin: 'Закріпити',
    moveToWorkspace: 'Перемістити в простір…',
  },
  /** The dialog that changes a collection's folder, and its refusals. */
  relocate: {
    title: (name: string): string => `Змінити теку колекції «${name}»`,
    field: 'Тека з файлами колекції',
    overlap: 'Тека перетинається з іншою колекцією або кошиком',
    noFiles: 'Тут немає кадрів колекції',
    anonymous: 'Теку сеансу не змінити',
    failed: 'Теку не змінено',
    /** The toast of a done relocation: how many of the frames were found in the new folder. */
    found: (args: { found: number; frames: number; noun: string }): string =>
      `Знайдено ${String(args.found)} з ${String(args.frames)} ${args.noun}`,
    /** The same toast when some descriptions were not updated: `head` is the toast above. */
    withSidecars: (head: string, failed: number): string =>
      `${head}. Не оновлено описів: ${String(failed)}`,
  },
  /** The storage place of a workspace: the refusals and the toast. */
  place: {
    overlap: 'Місце всередині колекції',
    anonymous: 'У сеансу немає місця',
    failed: 'Місце не змінено',
    changed: 'Місце змінено',
  },
  /** The delete of a collection. */
  deleteCollection: {
    /** The question: `counts` is the list of what it takes («14 кадрів, 2 референси»). */
    withCounts: (name: string, counts: string): string =>
      `Видалити назавжди колекцію «${name}»: ${counts}?`,
    empty: (name: string): string => `Видалити назавжди колекцію «${name}»?`,
    unknown: (name: string): string => `Видалити назавжди колекцію «${name}» з усім, що в ній?`,
    done: (name: string): string => `Колекцію «${name}» видалено`,
    failed: 'Колекцію не видалено',
    inTrash: (name: string): string => `Колекція «${name}» у кошику`,
  },
  /** The delete of a workspace. */
  deleteWorkspace: {
    title: (name: string): string => `Видалити простір «${name}»?`,
    done: (name: string): string => `Простір «${name}» видалено`,
    unread: 'Вміст простору не прочитано',
    whatToDo: 'Що зробити з вмістом',
    moveToWorkspace: 'Перенести в простір',
    keepCollections: 'Зберегти колекції',
    intoOne: 'В одну колекцію',
    how: 'Як перенести',
    moveTrash: 'Перенести кошик',
    trashElse: 'Інакше кадри з кошика буде видалено назавжди',
  },
};
