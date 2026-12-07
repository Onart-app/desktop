import { common } from '../../common.ts';
import { frame } from '../entities/frame.ts';
import { galleryMove } from '../entities/gallery-move.ts';
import { modelFiles } from '../entities/model-files.ts';
import { workspace } from '../entities/workspace.ts';
import { cSettingsFolders } from './c-settings-folders.ts';
import { cSettingsLlm } from './c-settings-llm.ts';

/** The Ukrainian words of `web/widgets/c-settings-models`. */
export const cSettingsModels = {
  params: cSettingsLlm.tabs.params,
  files: cSettingsLlm.files,
  noModels: cSettingsLlm.noModels,
  /** A model the catalog does not have (the detail's gap line). */
  notInCatalog: 'Моделі немає в каталозі',
  /** The two folders a model file of the user's own is dropped into. */
  dropWhole: 'Повний файл',
  dropDiffusionOnly: 'Лише дифузійна частина',
  cardTooOld: 'Потребує новішої відеокарти',
  filesChecking: galleryMove.checking,
  /** The family of a file and the rows that tell it. */
  family: 'Родина',
  name: common.name,
  // Hint: the model is run by the engine workflow of the chosen family.
  familyRule: 'Модель малює за графом цієї родини',
  license: common.license,
  familyChanged: 'Родину файлу змінено',
  notSaved: workspace.look.notSaved,
  /** The local file's section. */
  file: modelFiles.file,
  folder: workspace.look.icons.folder,
  size: frame.params.size,
  fileNote: 'Опис файлу',
  /** The toasts and acts of the parameters and of the file choice. */
  pathCopied: cSettingsFolders.pathCopied,
  paramsChanged: 'Параметри моделі змінено',
  paramsNotSaved: cSettingsLlm.paramsNotSaved,
  variantChanged: 'Файл моделі змінено',
};
