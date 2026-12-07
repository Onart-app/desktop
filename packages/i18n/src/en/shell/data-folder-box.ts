import type { dataFolderBox as ukSibling } from '../../uk/shell/data-folder-box.ts';
import type { Words } from '../../words.ts';

/** The English words of `shell/data-folder-box`. */
export const dataFolderBox = {
  missingHeading: 'The data folder was not found',
  missing: (folder: string): string => `The folder <b>${folder}</b> was not found.`,
  missingAdvice: 'If it is on an external drive, connect the drive and try again.',
  unusableHeading: 'The data folder could not be used',
  defaultFolderNote: (button: string, product: string, folder: string): string =>
    `“${button}” starts ${product} from the folder <b>${folder}</b> and remembers it: your collections in the previous folder stay where they are, but they will not be visible there.`,
  pointerFailed: (reason: string): string => `Could not write the pointer to the folder: ${reason}`,
  folderTitles: {
    gallery: 'Choose the gallery folder',
    models: 'Choose the models folder',
    engine: 'Choose the engine folder',
    data: 'Choose the data folder',
    root: 'Choose the Onart folder',
    project: 'Choose the collection folder',
    place: 'Choose a location for collections',
    transfer: 'Choose a folder for the transfer file',
  },
  fileTitles: {
    transfer: 'Choose a settings or gallery file',
  },
  zipFiles: 'ZIP archives',
} satisfies Words<typeof ukSibling>;
