/**
 * The Ukrainian words of `shell/data-folder-box`: the page for a data folder that cannot be used, and the titles of the folder
 * dialogs the bridge opens. The arguments of the page leaves reach them already escaped (the leaves hold HTML).
 */
export const dataFolderBox = {
  missingHeading: 'Теку даних не знайдено',
  missing: (folder: string): string => `Теку <b>${folder}</b> не знайдено.`,
  missingAdvice: 'Якщо це зовнішній диск, підключіть його і спробуйте знову.',
  unusableHeading: 'Теку даних не вдалося використати',
  defaultFolderNote: (button: string, product: string, folder: string): string =>
    `«${button}» запустить ${product} з теки <b>${folder}</b> і запамʼятає її: ваші колекції з попередньої теки лишаться на місці, але їх там не буде видно.`,
  pointerFailed: (reason: string): string => `Не вдалося записати вказівник на теку: ${reason}`,
  folderTitles: {
    gallery: 'Обрати теку галереї',
    models: 'Обрати теку моделей',
    engine: 'Обрати теку рушія',
    data: 'Обрати теку даних',
    root: 'Обрати теку Onart',
    project: 'Обрати теку колекції',
    place: 'Обрати місце для колекцій',
    transfer: 'Обрати теку для файлу перенесення',
  },
  /** The titles of the open-file dialogs the bridge opens, by what the file is for. */
  fileTitles: {
    transfer: 'Обрати файл налаштувань або галереї',
  },
  /** The name of the file kind the open-file dialog lists (`.zip` files). */
  zipFiles: 'Архіви ZIP',
};
