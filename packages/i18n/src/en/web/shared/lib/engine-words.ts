import type { engineWords as ukSibling } from '../../../../uk/web/shared/lib/engine-words.ts';
import type { Words } from '../../../../words.ts';

/** The English words of `web/shared/lib/engine-words`. */
export const engineWords = {
  engineMissing: 'Engine not installed',
  latestVersion: 'Latest version',
  updateAvailable: 'Update available',
  notInstalled: 'Not installed',
  updateEngine: 'Update engine',
  copyReport: 'Copy report',
  llamaOwn: 'Custom build: the app does not update it',
  engineInstalling: 'The engine is installing',
  noProject: 'Choose a collection first',
  modelFilesMissing: 'A model file is missing',
  modelFilesMissingShort: 'no files',
  modelFilesMissingText: (labels: string): string => `A model file is missing: ${labels}`,
  previewDecoderName: 'Preview decoder',
  localFileGone: 'The file is gone from the folder',
} satisfies Words<typeof ukSibling>;
