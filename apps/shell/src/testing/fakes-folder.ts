/**
 * A fake {@link DataFolderFilesPort} and its synchronous {@link DataFolderLookPort}: files and
 * folders in memory, every operation recorded, each able to fail. Only test files import this file.
 */
import type { DataFolderFilesPort, DataFolderLookPort, SavedFilesPort } from '../ports.ts';

/** The home folder the fake look reports. */
export const FAKE_HOME = 'C:\\Users\\Test';

/** In-memory files and folders for the pointer logic. */
export interface FakeFiles extends DataFolderFilesPort {
  /** The start-up look over the same files and folders (`resolveDataFolder`). */
  readonly look: DataFolderLookPort;
  /** File path to its text. */
  readonly texts: Map<string, string>;
  /** The folders that exist. */
  readonly folders: Set<string>;
  /** Every operation, in order: `read:<file>`, `make:<folder>`, `write:<file>`. */
  readonly log: string[];
  /** Makes `readText` reject (a pointer that cannot be read). */
  readFails: boolean;
  /** Makes `isFolder` reject (a drive that cannot be checked). */
  statFails: boolean;
  /** Makes `makeFolder` reject. */
  makeFails: boolean;
  /** Makes `writeAtomic` reject. */
  writeFails: boolean;
}

/** A fresh {@link FakeFiles} with nothing in it. */
export const fakeFiles = (): FakeFiles => {
  const files: FakeFiles = {
    texts: new Map(),
    folders: new Set(),
    log: [],
    readFails: false,
    statFails: false,
    makeFails: false,
    writeFails: false,
    look: {
      home: FAKE_HOME,
      readText: (file) => {
        files.log.push(`read:${file}`);
        if (files.readFails) throw new Error('EACCES');
        return files.texts.get(file);
      },
      isFolder: (path) => {
        if (files.statFails) throw new Error('EACCES');
        return files.folders.has(path);
      },
      isFile: (path) => {
        if (files.statFails) throw new Error('EACCES');
        return files.texts.has(path);
      },
      makeFolder: (path) => {
        files.log.push(`make:${path}`);
        if (files.makeFails) throw new Error('EACCES');
        files.folders.add(path);
      },
    },
    makeFolder: (path) => {
      files.log.push(`make:${path}`);
      if (files.makeFails) return Promise.reject(new Error('EACCES'));
      files.folders.add(path);
      return Promise.resolve();
    },
    writeAtomic: (file, text) => {
      files.log.push(`write:${file}`);
      if (files.writeFails) return Promise.reject(new Error('ENOSPC'));
      files.texts.set(file, text);
      return Promise.resolve();
    },
    readText: (file) => {
      files.log.push(`read:${file}`);
      if (files.readFails) return Promise.reject(new Error('EACCES'));
      return Promise.resolve(files.texts.get(file));
    },
    exists: (file) => Promise.resolve(files.texts.has(file)),
  };
  return files;
};

/** In-memory files a save left outside the data folder. */
export interface FakeSavedFiles extends SavedFilesPort {
  /** File path to its text. */
  readonly texts: Map<string, string>;
  /** Every operation, in order: `remove-empty:<file>`. */
  readonly log: string[];
  /** Makes `removeIfEmpty` reject. */
  removeFails: boolean;
}

/** A fresh {@link FakeSavedFiles} with nothing in it. */
export const fakeSavedFiles = (): FakeSavedFiles => {
  const files: FakeSavedFiles = {
    texts: new Map(),
    log: [],
    removeFails: false,
    removeIfEmpty: (file) => {
      files.log.push(`remove-empty:${file}`);
      if (files.removeFails) return Promise.reject(new Error('EBUSY'));
      if (files.texts.get(file) !== '') return Promise.resolve(false);
      files.texts.delete(file);
      return Promise.resolve(true);
    },
  };
  return files;
};
