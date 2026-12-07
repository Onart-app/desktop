import { AppError } from '@onart/contracts';

import { volumeRootOf } from '../application/volumes.ts';

import type { FrameFiles } from '../application/ports.ts';

/** What {@link withVolumes} adds to a fake disk. */
export interface Unpluggable {
  /** Takes a volume off (`Z:\`, `\\server\share\`): nothing on it exists, reads and moves fail, a delete is the real one's «not there». */
  unplug(root: string): void;
  /** Puts it back: its files are as they were. */
  plug(root: string): void;
}

/**
 * `files` with volumes: every volume root exists (a drive letter or a share is there) until `unplug` takes it off, and a path on an
 * unplugged volume behaves as it does on a real disk with the drive off: it does not exist, a read finds nothing, a move or a write
 * fails, and `remove` answers done (the real port reads `ENOENT` as a file already gone).
 */
export const withVolumes = <T extends FrameFiles>(files: T): T & Unpluggable => {
  const off = new Set<string>();
  const down = (path: string): boolean => off.has(volumeRootOf(path).toLowerCase());
  const gone = (path: string): Promise<never> =>
    Promise.reject(new AppError('NOT_FOUND', `No file ${path}`, { details: { path } }));
  const unwritable = (path: string): Promise<never> =>
    Promise.reject(new AppError('INTERNAL', `The volume of ${path} is not there`));
  return {
    ...files,
    unplug: (root) => {
      off.add(root.toLowerCase());
    },
    plug: (root) => {
      off.delete(root.toLowerCase());
    },
    exists: (path) => {
      if (down(path)) {
        return Promise.resolve(false);
      }
      return path !== '' && path === volumeRootOf(path)
        ? Promise.resolve(true)
        : files.exists(path);
    },
    inspect: (path) => (down(path) ? gone(path) : files.inspect(path)),
    readText: (path) => (down(path) ? Promise.resolve(undefined) : files.readText(path)),
    moveIn: (source, target) => {
      if (down(source)) {
        return gone(source);
      }
      return down(target) ? unwritable(target) : files.moveIn(source, target);
    },
    cropIn: (source, target, box) => {
      if (down(source)) {
        return gone(source);
      }
      return down(target) ? unwritable(target) : files.cropIn(source, target, box);
    },
    copyIn: (source, target, options) => {
      if (down(source)) {
        return gone(source);
      }
      return down(target) ? unwritable(target) : files.copyIn(source, target, options);
    },
    remove: (path) => (down(path) ? Promise.resolve() : files.remove(path)),
    writeText: (path, text) => (down(path) ? unwritable(path) : files.writeText(path, text)),
    writeBytes: (path, bytes) => (down(path) ? unwritable(path) : files.writeBytes(path, bytes)),
    removeEmptyFolder: (path, root) =>
      down(path) ? Promise.resolve(false) : files.removeEmptyFolder(path, root),
    removeTemps: (folder) => (down(folder) ? Promise.resolve(0) : files.removeTemps(folder)),
  };
};
