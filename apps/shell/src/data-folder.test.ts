import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  INSTALL_FOLDERS_FILE,
  POINTER_FILE,
  STUDIO_DATABASE,
  defaultRoot,
  earlierDataDir,
  pointerFile,
  pointerText,
  readPointer,
  rootDataDir,
} from '@onart/contracts/light';
import { DATA_FOLDER_LAYOUTS } from '@onart/contracts/testing';

import { resolveDataFolder } from './data-folder.ts';
import { FAKE_HOME, fakeFiles } from './testing/fakes-folder.ts';

const INSTALL = join('E:\\', 'Onart');
const POINTER = pointerFile(INSTALL);
const EARLIER = earlierDataDir(INSTALL);
const DEFAULT = rootDataDir(defaultRoot(FAKE_HOME));
const ELSEWHERE = join('F:\\', 'Art', 'Onart-data');

describe('resolveDataFolder: the order', () => {
  it('takes --data-dir first, whatever the pointer says, and reads nothing', () => {
    const files = fakeFiles();
    files.texts.set(POINTER, pointerText(ELSEWHERE));
    files.folders.add(ELSEWHERE);
    const dir = join('E:\\', 'scratch', 'data');
    expect(resolveDataFolder({ explicit: dir, install: INSTALL, look: files.look })).toEqual({
      kind: 'ready',
      dataDir: dir,
      source: 'args',
    });
    expect(files.log).toEqual([]);
  });

  it('then the pointer in the install folder', () => {
    const files = fakeFiles();
    files.texts.set(POINTER, pointerText(ELSEWHERE));
    files.folders.add(ELSEWHERE);
    expect(resolveDataFolder({ explicit: undefined, install: INSTALL, look: files.look })).toEqual({
      kind: 'ready',
      dataDir: ELSEWHERE,
      source: 'pointer',
    });
    expect(files.log).toEqual([`read:${POINTER}`]);
  });

  it('then the home folder’s Onart data folder, which is created when it is missing', () => {
    const files = fakeFiles();
    expect(resolveDataFolder({ explicit: undefined, install: INSTALL, look: files.look })).toEqual({
      kind: 'ready',
      dataDir: DEFAULT,
      source: 'default',
    });
    expect(files.folders.has(DEFAULT)).toBe(true);
    expect(files.log).toEqual([`read:${POINTER}`, `make:${DEFAULT}`]);
  });

  it('a program in an Onart folder’s app folder takes that folder’s data, made beside it; no other install folder does', () => {
    const onart = join('F:\\', 'My Onart');
    const program = join(onart, 'App');
    const files = fakeFiles();
    expect(resolveDataFolder({ explicit: undefined, install: program, look: files.look })).toEqual({
      kind: 'ready',
      dataDir: join(onart, 'data'),
      source: 'default',
    });
    expect(files.folders.has(join(onart, 'data'))).toBe(true);
    expect(files.folders.has(DEFAULT)).toBe(false);

    // an old layout's install folder, and an app folder on a drive's top, keep the home folder's root
    for (const install of [INSTALL, join('F:\\', 'app')]) {
      const other = fakeFiles();
      expect(resolveDataFolder({ explicit: undefined, install, look: other.look })).toEqual({
        kind: 'ready',
        dataDir: DEFAULT,
        source: 'default',
      });
    }
  });

  describe('a program in an app folder whose earlier build kept its data elsewhere', () => {
    const onart = join('D:\\', 'Onart');
    const program = join(onart, 'app');
    const own = join(onart, 'data');
    const resolveIn = (files: ReturnType<typeof fakeFiles>) =>
      resolveDataFolder({ explicit: undefined, install: program, look: files.look });

    it('an update opens the old default that holds the studio, and makes no empty folder beside the program', () => {
      const files = fakeFiles();
      files.folders.add(DEFAULT);
      files.texts.set(join(DEFAULT, STUDIO_DATABASE), 'db');
      expect(resolveIn(files)).toEqual({ kind: 'ready', dataDir: DEFAULT, source: 'default' });
      expect(files.folders.has(own)).toBe(false);
    });

    it('an update opens the folder its old pointer names', () => {
      const files = fakeFiles();
      files.texts.set(pointerFile(program), pointerText(ELSEWHERE));
      files.folders.add(ELSEWHERE);
      files.texts.set(join(DEFAULT, STUDIO_DATABASE), 'db');
      expect(resolveIn(files)).toEqual({ kind: 'ready', dataDir: ELSEWHERE, source: 'pointer' });
    });

    it('a fresh install takes the Onart folder’s data though the old default holds a studio, and keeps it at the next start', () => {
      const files = fakeFiles();
      files.texts.set(join(DEFAULT, STUDIO_DATABASE), 'db');
      const handoff = join(program, 'resources', INSTALL_FOLDERS_FILE);
      files.texts.set(handoff, '{}');
      expect(resolveIn(files)).toEqual({ kind: 'ready', dataDir: own, source: 'default' });
      expect(files.folders.has(own)).toBe(true);
      // the first start read the handoff and deleted it, and its studio wrote its database
      files.texts.delete(handoff);
      files.texts.set(join(own, STUDIO_DATABASE), 'db');
      expect(resolveIn(files)).toEqual({ kind: 'ready', dataDir: own, source: 'default' });
    });
  });

  it('never reads a pointer in a dev run: without --data-dir there is nothing to find', () => {
    const files = fakeFiles();
    files.texts.set(POINTER, pointerText(ELSEWHERE));
    const found = resolveDataFolder({ explicit: undefined, install: undefined, look: files.look });
    expect(found).toEqual({ kind: 'unset', message: '--data-dir <dir> is required' });
    expect(files.log).toEqual([]);
  });
});

describe('resolveDataFolder: the root', () => {
  it('a { root } pointer names the root’s data folder, and an earlier { dataDir } pointer names its folder as it is', () => {
    const root = join('F:\\', 'Studio');
    for (const [text, dataDir] of [
      [`{"root": ${JSON.stringify(root)}}`, rootDataDir(root)],
      [`{"dataDir": ${JSON.stringify(ELSEWHERE)}}`, ELSEWHERE],
    ] as const) {
      const files = fakeFiles();
      files.texts.set(POINTER, text);
      files.folders.add(dataDir);
      expect(
        resolveDataFolder({ explicit: undefined, install: INSTALL, look: files.look }),
      ).toEqual({
        kind: 'ready',
        dataDir,
        source: 'pointer',
      });
    }
  });

  it('an earlier build’s data folder in the install folder is used as it is, and no folder is made beside it', () => {
    const files = fakeFiles();
    files.folders.add(EARLIER);
    expect(resolveDataFolder({ explicit: undefined, install: INSTALL, look: files.look })).toEqual({
      kind: 'ready',
      dataDir: EARLIER,
      source: 'default',
    });
    expect(files.log.filter((entry) => entry.startsWith('make:'))).toEqual([]);
  });

  it('writes { root } for a root’s data folder and { dataDir } for any other, and each reads back to its folder', () => {
    const data = rootDataDir(join('F:\\', 'Studio'));
    expect(JSON.parse(pointerText(data))).toEqual({ root: join('F:\\', 'Studio') });
    expect(readPointer(pointerText(data))).toBe(data);
    expect(JSON.parse(pointerText(ELSEWHERE))).toEqual({ dataDir: ELSEWHERE });
    expect(readPointer(pointerText(ELSEWHERE))).toBe(ELSEWHERE);
  });

  it('keeps { dataDir } for a data folder on a drive’s top: a whole drive is no root', () => {
    const top = join('E:\\', 'data');
    expect(JSON.parse(pointerText(top))).toEqual({ dataDir: top });
    expect(readPointer(pointerText(top))).toBe(top);
  });
});

describe('resolveDataFolder: a pointer that cannot start the studio', () => {
  it('a pointer to a folder that is not there is a problem, and nothing is created', () => {
    const files = fakeFiles();
    files.texts.set(POINTER, pointerText(ELSEWHERE));
    expect(resolveDataFolder({ explicit: undefined, install: INSTALL, look: files.look })).toEqual({
      kind: 'problem',
      problem: { kind: 'missing', folder: ELSEWHERE },
    });
    expect(files.log.filter((entry) => entry.startsWith('make:'))).toEqual([]);
    expect(files.folders.size).toBe(0);
  });

  it('a pointer folder that cannot be checked is a problem, not a crash', () => {
    const files = fakeFiles();
    files.texts.set(POINTER, pointerText(ELSEWHERE));
    files.statFails = true;
    expect(resolveDataFolder({ explicit: undefined, install: INSTALL, look: files.look })).toEqual({
      kind: 'problem',
      problem: { kind: 'missing', folder: ELSEWHERE },
    });
  });

  it.each([
    ['text that is not JSON', 'this is not json'],
    ['JSON of another shape', '["E:\\\\x"]'],
    ['no root and no dataDir', '{}'],
    ['a root that is not text', '{"root": 7}'],
    ['a relative root', '{"root": "Onart"}'],
    ['a dataDir that is not text', '{"dataDir": 7}'],
    ['a relative dataDir', '{"dataDir": "data"}'],
    ['a network dataDir', '{"dataDir": "\\\\\\\\server\\\\share\\\\data"}'],
  ])('%s is a broken pointer, and nothing is created', (_name, text) => {
    const files = fakeFiles();
    files.texts.set(POINTER, text);
    const found = resolveDataFolder({ explicit: undefined, install: INSTALL, look: files.look });
    expect(found.kind).toBe('problem');
    expect(found).toMatchObject({ problem: { kind: 'broken' } });
    expect(files.log.filter((entry) => entry.startsWith('make:'))).toEqual([]);
  });

  it('a pointer to a folder on C: is followed: an installed app keeps no guard on the system drive', () => {
    const files = fakeFiles();
    const onC = join('C:\\', 'Users', 'x', 'data');
    files.texts.set(POINTER, pointerText(onC));
    files.folders.add(onC);
    expect(resolveDataFolder({ explicit: undefined, install: INSTALL, look: files.look })).toEqual({
      kind: 'ready',
      dataDir: onC,
      source: 'pointer',
    });
  });

  it('a pointer that cannot be read is a broken one, not a crash and not the default', () => {
    const files = fakeFiles();
    files.readFails = true;
    const found = resolveDataFolder({ explicit: undefined, install: INSTALL, look: files.look });
    expect(found).toMatchObject({ kind: 'problem', problem: { kind: 'broken' } });
    expect(files.folders.size).toBe(0);
  });

  it('skips a BOM, as Notepad writes one', () => {
    const files = fakeFiles();
    files.texts.set(POINTER, `\uFEFF${pointerText(ELSEWHERE)}`);
    files.folders.add(ELSEWHERE);
    expect(
      resolveDataFolder({ explicit: undefined, install: INSTALL, look: files.look }),
    ).toMatchObject({ kind: 'ready', dataDir: ELSEWHERE });
  });
});

describe('resolveDataFolder: the layouts the CLI reads too', () => {
  it('picks, for each layout of the shared table, the folder the table names', () => {
    for (const layout of DATA_FOLDER_LAYOUTS) {
      const files = fakeFiles();
      for (const [file, text] of Object.entries(layout.files)) files.texts.set(file, text);
      for (const folder of layout.folders) files.folders.add(folder);
      const look = { ...files.look, home: layout.home };
      const found = resolveDataFolder({ explicit: undefined, install: layout.install, look });
      expect(found, layout.name).toMatchObject(layout.expect);
    }
  });
});

describe('the pointer file', () => {
  it('is onart-data.json in the install folder, where an uninstall leaves it', () => {
    expect(POINTER_FILE).toBe('onart-data.json');
    expect(POINTER).toBe(join(INSTALL, 'onart-data.json'));
  });
});
