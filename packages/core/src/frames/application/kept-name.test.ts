import { describe, expect, it } from 'vitest';

import { A, B, frameOf, SESSION, setupMove, T1 } from '../../testing/move-world.ts';
import { markedPicture, sealedFilesOver } from '../../testing/session-world.ts';

import type { Frame } from '@onart/contracts';

/** The names a frame of the anonymous session takes when it is kept: as if it had just been made. */
describe('a frame kept from the anonymous session', () => {
  const container = (n: number): string =>
    `${SESSION.outputRoot.win}\\frm_000000000${String(n)}.png`;
  const sessionFrame = (n: number, over: Partial<Frame> = {}): Frame =>
    frameOf(n, T1, {
      projectId: SESSION.id,
      files: {
        image: { win: container(n), wsl: '/x' },
        sidecar: { win: container(n), wsl: '/x' },
      },
      ...over,
    });

  /** The move world holding `frames` of the session, each sealed on the world's own disk. */
  const setup = async (frames: Frame[]) => {
    const w = setupMove(frames, { session: (disk) => sealedFilesOver(disk).pictures });
    for (const frame of frames) {
      w.memory.disk.delete(frame.files.image.win);
      await w.session?.write(frame.files.image.win, '{}', markedPicture());
    }
    return w;
  };
  const nameOf = (w: Awaited<ReturnType<typeof setup>>, frame: Frame): string | undefined =>
    w.repo.findById(frame.id)?.files.image.win;

  it('lands under <topic>_<model>_<profile>_s<seed>, not its id, and takes _v2 on a clash', async () => {
    const first = sessionFrame(1);
    const second = sessionFrame(3, { seed: 1 });
    const w = await setup([first, second]);

    await w.moveFrames({ ids: [first.id], projectId: A.id });
    await w.moveFrames({ ids: [second.id], projectId: A.id });

    expect(nameOf(w, first)).toBe('E:\\alpha\\main_fake-model_sketch_s1.png');
    expect(nameOf(w, second)).toBe('E:\\alpha\\main_fake-model_sketch_s1_v2.png');
  });

  it('lands an import under the name it was sent with', async () => {
    const imported = sessionFrame(1, {
      origin: 'imported',
      upload: { name: 'my photo.JPG', format: 'jpeg', bytes: 10 },
    });
    const w = await setup([imported]);

    await w.moveFrames({ ids: [imported.id], projectId: A.id });

    expect(nameOf(w, imported)).toBe('E:\\alpha\\my photo.png');
  });

  it('lands a post-processed child after its parent’s name, the parent being still in the session', async () => {
    const parent = sessionFrame(2);
    const child = sessionFrame(1, { mode: 'upscale-2048', parentId: parent.id });
    const w = await setup([child, parent]);

    await w.moveFrames({ ids: [child.id], projectId: B.id });

    expect(nameOf(w, child)).toBe('E:\\bravo\\main_fake-model_sketch_s2_2048.png');
  });
});
