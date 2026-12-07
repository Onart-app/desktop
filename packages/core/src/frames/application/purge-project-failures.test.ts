import { describe, expect, it } from 'vitest';

import {
  closedFor as closed,
  PURGE_FERN as FERN,
  purgeAsset as asset,
  purgeFrame as frame,
  purgeIdOf as idOf,
  setupPurge as setup,
} from '../../testing/purge-project-world.ts';

/** `purgeProject` when a file will not go (another program holds it): what is deleted anyway, what is announced, how a retry ends. */
describe('purgeProject and a file that will not go', () => {
  it('keeps the frames purged before a failure, announces them and finishes on a retry', async () => {
    const s = setup([frame(1, FERN), frame(2, FERN)]);
    const real = s.files.remove.bind(s.files);
    let broken = true;
    s.files.remove = (path) =>
      broken && path.endsWith('n1.png') ? Promise.reject(new Error('locked')) : real(path);

    await expect(closed(s, FERN.id).purgeProject(FERN)).rejects.toThrow('locked');
    // the list is newest first, so frame 2 went first
    expect(s.repo.findById(idOf(2))?.status).toBe('purged');
    expect(s.repo.findById(idOf(1))?.status).toBe('active');
    expect(s.bus.events.map((event) => event.data)).toEqual([{ ids: [idOf(2)] }]);

    broken = false;
    // the frame purged before the failure has no files and is not listed again
    expect(await s.purgeProject(FERN)).toEqual({ frames: 1, assets: 0, kept: 0 });
    expect(s.repo.findById(idOf(1))?.status).toBe('purged');
    expect(s.files.disk.size).toBe(0);
  });

  it('goes on past a locked file: the frames after it and the reference files go, the first failure is thrown after they have', async () => {
    const ref = asset('a', FERN, `E:\\gallery\\fern\\.onart\\refs\\${'a'.repeat(64)}.png`, 'a');
    const s = setup([frame(1, FERN), frame(2, FERN)], { assets: [ref] });
    const real = s.files.remove.bind(s.files);
    // the list is newest first: frame 2 is the first to be tried
    s.files.remove = (path) =>
      path.endsWith('n2.png') ? Promise.reject(new Error('locked')) : real(path);

    await expect(closed(s, FERN.id).purgeProject(FERN)).rejects.toThrow('locked');

    expect(s.repo.findById(idOf(2))?.status).toBe('active');
    expect(s.repo.findById(idOf(1))?.status).toBe('purged');
    expect(s.files.disk.has(ref.path.win)).toBe(false);
    expect(s.bus.events.map((event) => event.data)).toEqual([{ ids: [idOf(1)] }]);
  });
});
