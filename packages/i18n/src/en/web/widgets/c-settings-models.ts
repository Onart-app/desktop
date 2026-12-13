import type { cSettingsModels as ukSibling } from '../../../uk/web/widgets/c-settings-models.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-settings-models`. */
export const cSettingsModels = {
  params: 'Parameters',
  files: 'Files',
  noModels: 'No models',
  notInCatalog: 'The model is not in the catalog',
  dropWhole: 'Whole file',
  dropDiffusionOnly: 'Diffusion part only',
  cardTooOld: 'Needs a newer graphics card',
  filesChecking: 'Checking files',
  family: 'Family',
  name: 'Name',
  familyRule: "The model uses this family's workflow",
  license: 'License',
  familyChanged: "The file's family changed",
  notSaved: 'Not saved: try again',
  file: 'File',
  folder: 'Folder',
  size: 'Size',
  fileNote: 'File description',
  pathCopied: 'Path copied',
  paramsChanged: 'Model parameters changed',
  paramsNotSaved: 'Parameters not saved: try again',
  variantChanged: 'Model file changed',
} satisfies Words<typeof ukSibling>;
