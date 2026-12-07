import { win32 } from 'node:path';

import type { FrameFiles } from './ports.ts';

/** The volume root of a Windows absolute path: `E:\`, or `\\server\share\` for a network share. */
export const volumeRootOf = (path: string): string => win32.parse(path).root;

/** What the volume of a path answers: `present`, `absent` (the drive or share is not there) or `unreadable` (it did not say). */
export type VolumeState = 'present' | 'absent' | 'unreadable';

/**
 * Builds the question «is the volume of this path there?» with three answers: `present` (its root exists), `absent` (a clean
 * «not found» for the root: `exists` answered `false`, which the port promises only for a path that is not there) or `unreadable`
 * (`exists` threw, whatever the code: access denied, a disk error, Node's `UNKNOWN` for an empty card slot or a share whose login
 * expired, which in code cannot be told apart). A file that is not there reads as
 * gone only while its volume is `present`; `forget` acts only on `absent`, since an `unreadable` drive may still hold the file.
 * Each root is asked once per built check, so build one per call.
 */
export const makeVolumeCheck = (files: Pick<FrameFiles, 'exists'>) => {
  const asked = new Map<string, Promise<VolumeState>>();
  return (path: string): Promise<VolumeState> => {
    const root = volumeRootOf(path);
    if (root === '') {
      return Promise.resolve('present');
    }
    const key = root.toLowerCase();
    let state = asked.get(key);
    if (state === undefined) {
      state = files.exists(root).then(
        (there): VolumeState => (there ? 'present' : 'absent'),
        (): VolumeState => 'unreadable',
      );
      asked.set(key, state);
    }
    return state;
  };
};
