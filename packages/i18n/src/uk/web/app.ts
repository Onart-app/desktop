/** The Ukrainian words of `web/app`: the shell's field menu, the watches that speak off screen, the reload offer. */
export const app = {
  /** The rows of a text field's menu that the shared tables do not own. */
  textMenu: {
    cut: 'Вирізати',
    paste: 'Вставити',
  },
  /** The gallery move ended well. */
  galleryMoved: 'Галерею перенесено',
  /** The gallery move failed. */
  galleryMoveFailed: 'Перенесення не вдалося',
  /** The toast of an agent's note: who left it. */
  noteLeft: (author: string): string => `${author} залишив нотатку`,
  /** A download of image models ended. */
  modelsDownloaded: 'Моделі завантажено',
  /** A download of a LoRA ended. */
  loraDownloaded: 'LoRA завантажено',
  /** A download of an assistant model ended. */
  llmDownloaded: 'Модель завантажено',
  /** The page is older than the served build. */
  newVersion: 'Є нова версія інтерфейсу',
  /** The button that reloads the page. */
  reload: 'Оновити',
};
