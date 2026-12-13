// The layouts of an installed Onart that decide its data folder, with the folder each one gives: one table the shell's start and
// the CLI's lookup both run, so the two never pick different folders for one layout.
import type { DataFolderProblem, DataFolderReadPort, DataFolderSource } from '../data-folder.ts';

/** What the disk holds around one install folder, and what the order must answer there. */
export interface DataFolderLayout {
  readonly name: string;
  readonly install: string;
  readonly home: string;
  /** The files that exist, by path, with their text. */
  readonly files: Readonly<Record<string, string>>;
  /** The folders that exist. */
  readonly folders: readonly string[];
  readonly expect:
    | { readonly kind: 'ready'; readonly dataDir: string; readonly source: DataFolderSource }
    | { readonly kind: 'problem'; readonly problem: DataFolderProblem };
}

const HOME = 'H:\\Users\\Test';
const OLD_DEFAULT = `${HOME}\\Onart\\data`;
const HANDOFF = 'install-folders.json';

/** Every layout of the order, one row each. */
export const DATA_FOLDER_LAYOUTS: readonly DataFolderLayout[] = [
  {
    name: 'a pointer with a root',
    install: 'D:\\Onart',
    home: HOME,
    files: { 'D:\\Onart\\onart-data.json': '{"root":"F:\\\\Studio"}' },
    folders: ['F:\\Studio\\data'],
    expect: { kind: 'ready', dataDir: 'F:\\Studio\\data', source: 'pointer' },
  },
  {
    name: 'an earlier build’s pointer with a data folder',
    install: 'D:\\Onart',
    home: HOME,
    files: { 'D:\\Onart\\onart-data.json': '{"dataDir":"F:\\\\Art\\\\Onart-data"}' },
    folders: ['F:\\Art\\Onart-data'],
    expect: { kind: 'ready', dataDir: 'F:\\Art\\Onart-data', source: 'pointer' },
  },
  {
    name: 'a pointer to a folder that is not there',
    install: 'D:\\Onart',
    home: HOME,
    files: { 'D:\\Onart\\onart-data.json': '{"root":"F:\\\\Studio"}' },
    folders: [],
    expect: { kind: 'problem', problem: { kind: 'missing', folder: 'F:\\Studio\\data' } },
  },
  {
    name: 'an earlier build’s data folder beside the program',
    install: 'D:\\Onart',
    home: HOME,
    files: {},
    folders: ['D:\\Onart\\data'],
    expect: { kind: 'ready', dataDir: 'D:\\Onart\\data', source: 'default' },
  },
  {
    name: 'an old install folder with nothing yet',
    install: 'D:\\Onart',
    home: HOME,
    files: {},
    folders: [],
    expect: { kind: 'ready', dataDir: OLD_DEFAULT, source: 'default' },
  },
  {
    name: 'a program in the Onart folder’s app folder, a fresh install',
    install: 'D:\\Onart\\app',
    home: HOME,
    files: { [`D:\\Onart\\app\\resources\\${HANDOFF}`]: '{}' },
    folders: [],
    expect: { kind: 'ready', dataDir: 'D:\\Onart\\data', source: 'default' },
  },
  {
    name: 'a program in the app folder whose Onart folder holds the studio',
    install: 'D:\\Onart\\app',
    home: HOME,
    files: { 'D:\\Onart\\data\\studio.db': 'db', [`${OLD_DEFAULT}\\studio.db`]: 'db' },
    folders: ['D:\\Onart\\data'],
    expect: { kind: 'ready', dataDir: 'D:\\Onart\\data', source: 'default' },
  },
  {
    name: 'a program in the app folder updating an earlier build whose studio stayed at the old default',
    install: 'D:\\Onart\\app',
    home: HOME,
    files: { [`${OLD_DEFAULT}\\studio.db`]: 'db' },
    folders: [OLD_DEFAULT],
    expect: { kind: 'ready', dataDir: OLD_DEFAULT, source: 'default' },
  },
];

/** The read-only look at the disk `layout` describes. */
export const lookAt = (layout: DataFolderLayout): DataFolderReadPort => ({
  home: layout.home,
  readText: (file) => layout.files[file],
  isFolder: (path) => layout.folders.includes(path),
  isFile: (path) => Object.hasOwn(layout.files, path),
});
