import { count } from '../../../plural.ts';

import type { modelDelete as ukSibling } from '../../../uk/web/features/model-delete.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/features/model-delete`. */
export const modelDelete = {
  busyReason: 'Generating',
  downloadingReason: 'Downloading',
  modelDeleted: 'Model deleted',
  loraDeleted: 'LoRA deleted',
  fileDeleted: 'File deleted',
  quantDeleted: 'Quant deleted',
  nowChosen: (quant: string): string => `${quant} chosen`,
  becomesChosen: (quant: string): string => `${quant} becomes the chosen one`,
  assistantLeftEmpty: 'the assistant will have no model',
  assistantEmpty: 'Assistant has no model',
  choiceStuck: 'The choice was not changed',
  choiceNotBack: 'File restored, choice not put back',
  deletedFromProfiles: (base: string, n: number): string =>
    `${base} | in ${String(n)} ${count('en', n, { one: 'profile', other: 'profiles' })}`,
  keptShared: (n: number, users: string): string =>
    `Kept ${String(n)} shared ${count('en', n, { one: 'file', other: 'files' })}: ${users}`,
  withoutVision: (first: string): string => `Without vision: ${first}`,
  withoutFile: (first: string): string => `Without the file: ${first}`,
  modelGone: 'The model is already gone',
  nothingToDelete: 'Nothing to delete',
  fileInUse: 'File in use',
  recycleTooBig: 'Too big for the Recycle Bin',
  recycleOff: 'Recycle Bin off for this drive',
  forGoodTitle: 'Delete this file permanently?',
  sharedTitle: 'Delete the shared file?',
  undoExpired: 'The time to undo has run out',
  placeTaken: 'The location is already taken',
} satisfies Words<typeof ukSibling>;
