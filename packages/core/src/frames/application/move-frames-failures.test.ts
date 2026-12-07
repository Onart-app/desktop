import { describe, expect, it } from 'vitest';

import {
  A,
  B,
  T1,
  setupMove,
  frameOf,
  setupBare,
  textOf,
  twinsIn,
} from '../../testing/move-world.ts';
import { idOf, INFO } from '../../testing/frame-actions-world.ts';

import type { Project } from '@onart/contracts';

describe('moveFrames: failures, leftovers, locks', () => {
  it('leaves a frame exactly where it was when its sidecar cannot be moved, after the frames before it moved whole', async () => {
    const w = setupMove([frameOf(1, T1), frameOf(2, T1)]);
    const real = w.memory.moveIn.bind(w.memory);
    w.state.files = {
      ...w.memory,
      moveIn: (source, target) =>
        target.endsWith('pic2.json')
          ? Promise.reject(new Error('the disk refused'))
          : real(source, target),
    };

    await expect(w.moveFrames({ ids: [idOf(1), idOf(2)], projectId: B.id })).rejects.toThrow(
      'the disk refused',
    );

    expect(w.repo.findById(idOf(1))?.projectId).toBe(B.id);
    expect(w.repo.findById(idOf(2))).toMatchObject({
      projectId: A.id,
      files: { image: { win: 'E:\\alpha\\pic2.png' } },
    });
    expect(w.memory.disk.has('E:\\alpha\\pic2.png')).toBe(true);
    expect(w.memory.disk.has('E:\\bravo\\pic2.png')).toBe(false);
    expect(w.memory.disk.get('E:\\alpha\\pic2.json')?.text).toBe(`{"id":"${idOf(2)}","old":true}`);
    expect(w.bus.events.at(-1)).toMatchObject({ type: 'frame.updated', data: { ids: [idOf(1)] } });
  });

  it('leaves no empty group head in the target when the first frame cannot move (an open file)', async () => {
    const w = setupMove([frameOf(1, T1)]);
    w.state.files = {
      ...w.memory,
      moveIn: () => Promise.reject(new Error('EBUSY: the picture is open in a viewer')),
    };

    await expect(w.moveFrames({ ids: [idOf(1)], projectId: B.id })).rejects.toThrow('EBUSY');

    expect(twinsIn(w, B)).toEqual([]);
    expect(w.bus.events.some((event) => event.type === 'turn.created')).toBe(false);
    expect(w.repo.findById(idOf(1))?.projectId).toBe(A.id);
  });

  it('puts the old sidecar back with its own text when the rewritten one cannot be written', async () => {
    const w = setupMove([frameOf(1, T1)]);
    w.state.files = {
      ...w.memory,
      writeText: (path, text) =>
        path.startsWith('E:\\bravo')
          ? Promise.reject(new Error('no space'))
          : w.memory.writeText(path, text),
    };

    await expect(w.moveFrames({ ids: [idOf(1)], projectId: B.id })).rejects.toThrow('no space');

    expect(w.memory.disk.has('E:\\alpha\\pic1.png')).toBe(true);
    expect(w.memory.disk.has('E:\\bravo\\pic1.png')).toBe(false);
    expect(w.memory.disk.has('E:\\bravo\\pic1.json')).toBe(false);
    expect(textOf(w, 'E:\\alpha\\pic1.json')).toMatchObject({
      id: idOf(1),
      projectId: A.id,
      files: { image: { win: 'E:\\alpha\\pic1.png' } },
    });
    expect(textOf(w, 'E:\\alpha\\pic1.json')).not.toHaveProperty('old');
  });

  it('undoes the files when the row cannot be relocated', async () => {
    const w = setupMove([frameOf(1, T1)]);
    w.repo.relocate = () => {
      throw new Error('the index refused');
    };

    await expect(w.moveFrames({ ids: [idOf(1)], projectId: B.id })).rejects.toThrow(
      'the index refused',
    );
    expect(w.memory.disk.has('E:\\alpha\\pic1.png')).toBe(true);
    expect(w.memory.disk.has('E:\\bravo\\pic1.png')).toBe(false);
    expect(w.memory.disk.has('E:\\bravo\\pic1.json')).toBe(false);
    expect(w.memory.disk.get('E:\\alpha\\pic1.json')?.text).toContain(
      '"projectId": "prj_aaaaaaaaaa"',
    );
  });

  it('warns about a file left in the old place (a cross-drive move that could not unlink)', async () => {
    const w = setupMove([frameOf(1, T1)]);
    w.state.files = {
      ...w.memory,
      moveIn: (source, target) => {
        const file = w.memory.disk.get(source);
        if (file === undefined) {
          return Promise.reject(new Error('gone'));
        }
        w.memory.disk.set(target, file); // copied; the unlink "failed"
        return Promise.resolve();
      },
    };

    await w.moveFrames({ ids: [idOf(1)], projectId: B.id });

    expect(w.warnings.map((one) => one.details.path)).toEqual([
      'E:\\alpha\\pic1.png',
      'E:\\alpha\\pic1.json',
    ]);
    expect(w.warnings[0]).toMatchObject({ details: { frameId: idOf(1) } });
  });

  it('names the file a crashed move left in the target instead of failing or writing the frame again as _v2', async () => {
    const w = setupMove([frameOf(1, T1)]);
    // the first attempt moved the picture, then the studio died before the row followed: the old place lost it, the new one holds it
    w.memory.disk.delete('E:\\alpha\\pic1.png');
    w.memory.addImage('E:\\bravo\\pic1.png', INFO);

    await w.moveFrames({ ids: [idOf(1)], projectId: B.id });

    expect(w.repo.findById(idOf(1))).toMatchObject({
      projectId: B.id,
      files: {
        image: { win: 'E:\\bravo\\pic1.png' },
        sidecar: { win: 'E:\\bravo\\pic1.json' },
      },
    });
    expect(w.memory.disk.has('E:\\bravo\\pic1_v2.png')).toBe(false);
    expect(w.memory.disk.has('E:\\alpha\\pic1.json')).toBe(false); // the sidecar followed the picture
    expect(textOf(w, 'E:\\bravo\\pic1.json')).toMatchObject({ projectId: B.id });
  });

  it('does not take for the frame’s own a file of other bytes, one beside another’s sidecar, or one a row of a project on the same root names', async () => {
    const otherBytes = setupMove([frameOf(1, T1)]);
    otherBytes.memory.addImage('E:\\bravo\\pic1.png', { ...INFO, sha256: 'e'.repeat(64) });

    const otherSidecar = setupMove([frameOf(1, T1)]);
    otherSidecar.memory.addImage('E:\\bravo\\pic1.png', INFO);
    otherSidecar.memory.disk.set('E:\\bravo\\pic1.json', { text: 'the user’s' });

    const otherRow = setupMove([frameOf(1, T1)]);
    otherRow.memory.addImage('E:\\bravo\\pic1.png', INFO);
    const neighbour: Project = { ...B, id: 'prj_nnnnnnnnnn', slug: 'neighbour' };
    otherRow.projects.insert(neighbour);
    otherRow.repo.insert(
      frameOf(2, T1, {
        projectId: neighbour.id,
        files: {
          image: { win: 'E:\\bravo\\pic1.png', wsl: '/mnt/e/bravo/pic1.png' },
          sidecar: { win: 'E:\\bravo\\pic1.json', wsl: '/mnt/e/bravo/pic1.json' },
        },
      }),
    );

    for (const w of [otherBytes, otherSidecar, otherRow]) {
      w.memory.disk.delete('E:\\alpha\\pic1.png');
      await expect(w.moveFrames({ ids: [idOf(1)], projectId: B.id })).rejects.toThrow();
      expect(w.repo.findById(idOf(1))?.projectId).toBe(A.id);
    }
    expect(otherBytes.memory.disk.get('E:\\bravo\\pic1.png')?.info?.sha256).toBe('e'.repeat(64));
    expect(otherSidecar.memory.disk.get('E:\\bravo\\pic1.json')?.text).toBe('the user’s');
  });

  it('waits for an import into the target before it moves anything (the import lock comes first)', async () => {
    const w = setupMove([frameOf(1, T1)]);
    let release: () => void = () => undefined;
    const importing = w.importLock.run(
      B.id,
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const moving = w.moveFrames({ ids: [idOf(1)], projectId: B.id });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(w.repo.findById(idOf(1))?.projectId).toBe(A.id);

    release();
    await importing;
    await moving;
    expect(w.repo.findById(idOf(1))?.projectId).toBe(B.id);
  });

  it('answers INTERNAL where the studio has no relocation wired', async () => {
    const bare = setupBare();
    await expect(bare.moveFrames({ ids: [idOf(1)], projectId: B.id })).rejects.toMatchObject({
      code: 'INTERNAL',
    });
    await expect(bare.restoreFrames({ ids: [idOf(1)], projectId: B.id })).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });
});
