/** The Ukrainian words of `web/shared/lib/engine-words`: the engine's states and the refusals of a frame for want of its files. */
export const engineWords = {
  /** The engine is not installed: the one word for it. */
  engineMissing: 'Рушій не встановлено',
  /** The tooltip of the check by an engine's version when nothing newer is shipped. */
  latestVersion: 'Остання версія',
  /** The tooltip of the mark by an engine's version when a newer one is shipped. */
  updateAvailable: 'Є оновлення',
  /** Something is not installed: an engine's row, a catalog model that is not on disk. */
  notInstalled: 'Не встановлено',
  /** The engine's update: the white button at the end of an engine's row. */
  updateEngine: 'Оновити рушій',
  /** The icon on a failed install's row that copies its report. */
  copyReport: 'Копіювати звіт',
  /** Why no button stands on a llama-server the studio did not read as a build of its own supply. */
  llamaOwn: 'Власна збірка: застосунок її не оновлює',
  /** The engine is being installed or synced: a door that needs it refuses until it ends. */
  engineInstalling: 'Рушій встановлюється',
  /** What a toast says when a press needs a project and none is on screen. */
  noProject: 'Спершу оберіть колекцію',
  /** A frame cannot be made until the files of the chosen model are on disk: the refusal's head. */
  modelFilesMissing: 'Бракує файлу моделі',
  /** The short form of it, for a label line. */
  modelFilesMissingShort: 'немає файлів',
  /** The refusal for lack of model files, with the files named by `labels` («INT4», «BF16, INT4»). */
  modelFilesMissingText: (labels: string): string => `Бракує файлу моделі: ${labels}`,
  /** The name of the small decoder's file among the model files, beside the post-processing ones. */
  previewDecoderName: 'Декодер превʼю',
  /** The refusal when every missing file of the chosen model is one the user placed in their folders. */
  localFileGone: 'Файл зник із теки',
};
