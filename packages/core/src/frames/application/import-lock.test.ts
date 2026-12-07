import { describe, expect, it } from 'vitest';

import { fakeImageBytes } from '../../testing/index.ts';
import { file, OTHER, PROJECT, setupImport as setup, THREAD } from '../../testing/import-world.ts';

import type { Thread } from '@onart/contracts';

describe('makeImportFrames: unknown places', () => {
  it('answers NOT_FOUND for an unknown project, an unknown thread and a thread of another project', async () => {
    const s = setup();
    s.threads.insert({ ...THREAD, id: 'thr_bbbbbbbbbb', projectId: OTHER.id });
    const call = (input: { projectId: typeof PROJECT.id; threadId?: Thread['id'] }) =>
      s.importFrames({ author: 'user', files: [file('a.png')], ...input });

    await expect(call({ projectId: 'prj_zzzzzzzzzz' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(call({ projectId: PROJECT.id, threadId: 'thr_zzzzzzzzzz' })).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
    await expect(call({ projectId: PROJECT.id, threadId: 'thr_bbbbbbbbbb' })).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
    expect(s.frames.rows).toEqual([]);
  });
});

describe('makeImportFrames: serialized by the lock', () => {
  it('serializes parallel calls: the same bytes in two calls make one frame', async () => {
    const s = setup();
    const bytes = fakeImageBytes({ salt: 'race' });
    const call = () =>
      s.importFrames({
        projectId: PROJECT.id,
        author: 'user',
        files: [{ name: 'a.png', bytes }],
      });

    const [one, two] = await Promise.all([call(), call()]);

    expect([one.items[0]?.kind, two.items[0]?.kind]).toEqual(['added', 'existing']);
    expect(s.frames.rows).toHaveLength(1);
  });

  it('is busy for the project while a call waits or runs, and free after', async () => {
    const s = setup();
    expect(s.lock.busy(PROJECT.id)).toBe(false);

    const pending = s.importFrames({
      projectId: PROJECT.id,
      author: 'user',
      files: [file('a.png')],
    });
    expect(s.lock.busy(PROJECT.id)).toBe(true);
    expect(s.lock.busy(OTHER.id)).toBe(false);
    await pending;
    expect(s.lock.busy(PROJECT.id)).toBe(false);
  });

  it('reads the project again inside the lock: one deleted meanwhile is NOT_FOUND', async () => {
    const s = setup();
    // A first call holds the lock; the project goes away before the second one gets its turn.
    const gate = Promise.withResolvers<undefined>();
    const held = s.lock.run(PROJECT.id, () => gate.promise);
    const second = s.importFrames({
      projectId: PROJECT.id,
      author: 'user',
      files: [file('a.png')],
    });
    s.projects.rows.splice(0, s.projects.rows.length);

    gate.resolve(undefined);
    await held;

    await expect(second).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(s.frames.rows).toEqual([]);
  });

  it('goes on after a call failed', async () => {
    const s = setup();
    const failing = s.lock.run(PROJECT.id, () => Promise.reject(new Error('boom')));
    const next = s.importFrames({
      projectId: PROJECT.id,
      author: 'user',
      files: [file('a.png')],
    });

    await expect(failing).rejects.toThrow('boom');
    expect((await next).items).toHaveLength(1);
  });
});
