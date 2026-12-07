import { describe, expect, it } from 'vitest';

import { frameOf, SESSION, T1 } from '../../testing/move-world.ts';
import { markedPicture, sealedFilesOver } from '../../testing/session-world.ts';
import { makeMemoryFrameFiles } from '../testing/index.ts';
import { makeDragFile } from './drag-frame.ts';

import type { Project } from '@onart/contracts';

describe('the OS drag of a frame of the anonymous session', () => {
  it('leaves no plain file behind when the session ends during the write', async () => {
    const disk = makeMemoryFrameFiles();
    const { pictures } = sealedFilesOver(disk);
    const container = { win: `${SESSION.outputRoot.win}\frm_0000000001.png`, wsl: '/x' };
    const frame = frameOf(1, T1, {
      projectId: SESSION.id,
      files: { image: container, sidecar: container },
    });
    await pictures.write(container.win, '{}', markedPicture());
    let live: Project | undefined = SESSION;
    const drag = makeDragFile({
      getFrame: () => Promise.resolve(frame),
      projects: { findById: () => live },
      session: pictures,
      files: {
        ...disk,
        writeBytes: async (path, bytes) => {
          await disk.writeBytes(path, bytes);
          live = undefined; // the purge deleted the project and removed the folder before this file landed
        },
      },
      names: { frames: { findById: () => undefined }, short: () => 'model' },
    });

    await expect(drag({ id: frame.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });

    expect([...disk.disk.keys()]).toEqual([container.win]);
  });
});
