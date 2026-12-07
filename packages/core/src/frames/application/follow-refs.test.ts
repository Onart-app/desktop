import { describe, expect, it } from 'vitest';

import { A, B, SESSION, T1, frameOf } from '../../testing/move-world.ts';
import { MARKER, markedPicture, readableOn, setupSession } from '../../testing/session-world.ts';
import { fakeImageBytes } from '../../testing/index.ts';
import { makeFollowRefs, makeResolveFollowing } from './follow-refs.ts';
import { makeResolveImages } from './resolve-images.ts';

/** The session world with a second normal project `B`, and the step under test over it. */
const setup = () => {
  const w = setupSession();
  w.projects.insert(B);
  const follow = makeFollowRefs({
    frames: w.frames,
    assets: w.assets,
    projects: w.projects,
    session: w.pictures,
    frameBytes: w.frameBytes,
    uploadAsset: w.uploadAsset,
  });
  const resolve = makeResolveImages({ frames: w.frames, assets: w.assets });
  const preview = makeResolveFollowing({
    frames: w.frames,
    assets: w.assets,
    projects: w.projects,
    session: w.pictures,
  });
  return { ...w, follow, resolve, preview };
};

describe('makeFollowRefs', () => {
  it('imports a picture of another project once, and the next generation adds no asset', async () => {
    const w = setup();
    const own = await w.uploadAsset({ projectId: A.id, name: 'coat.png', bytes: fakeImageBytes() });

    const [first] = await w.follow(B.id, [own.id]);
    const [again] = await w.follow(B.id, [own.id]);

    expect(first).not.toBe(own.id);
    expect(again).toBe(first);
    expect(w.assets.listByProject(B.id)).toHaveLength(1);
    expect(w.resolve(B.id, [first as `ast_${string}`])[0]).toMatchObject({ sha256: own.sha256 });
  });

  it('takes a frame of another project, a trashed one too, and keeps what belongs to the project as it is', async () => {
    const w = setup();
    const frame = frameOf(1, T1, { status: 'trashed' });
    w.frames.insert(frame);
    w.files.disk.set(frame.files.image.win, { bytes: fakeImageBytes({ salt: 'frame' }) });
    const mine = await w.uploadAsset({
      projectId: B.id,
      name: 'mine.png',
      bytes: fakeImageBytes(),
    });

    const [moved, kept] = await w.follow(B.id, [frame.id, mine.id]);

    expect(kept).toBe(mine.id);
    expect(moved).toMatch(/^ast_/);
    expect(w.assets.findById(moved as `ast_${string}`)).toMatchObject({ projectId: B.id });
  });

  it('leaves a frame of the session alone in a normal project, so the resolver refuses it', async () => {
    const w = setup();
    const secret = await w.save({ bytes: markedPicture() });

    const followed = await w.follow(A.id, [secret.id]);

    expect(followed).toEqual([secret.id]);
    expect(w.assets.listByProject(A.id)).toEqual([]);
    expect(() => w.resolve(A.id, followed)).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });

  it('answers a picture about to follow from its row, importing nothing, and still refuses a session frame', async () => {
    const w = setup();
    const own = await w.uploadAsset({ projectId: A.id, name: 'coat.png', bytes: fakeImageBytes() });
    const secret = await w.save({ bytes: markedPicture() });
    const files = w.files.disk.size;

    expect(w.preview(B.id, [own.id])[0]).toMatchObject({ width: own.width, height: own.height });
    expect(w.assets.listByProject(B.id)).toEqual([]);
    expect(w.files.disk.size).toBe(files);
    expect(() => w.preview(A.id, [secret.id])).toThrow(
      expect.objectContaining({ code: 'NOT_FOUND' }),
    );
  });

  it('seals a normal picture that goes into the session, and leaves a ref that names nothing', async () => {
    const w = setup();
    const own = await w.uploadAsset({
      projectId: A.id,
      name: 'ref.png',
      bytes: markedPicture('plain'),
    });
    const plain = readableOn(w.files.disk, MARKER);

    const [sealed, unknown] = await w.follow(SESSION.id, [own.id, 'ast_9999999999']);

    expect(unknown).toBe('ast_9999999999');
    const asset = w.assets.findById(sealed as `ast_${string}`);
    if (asset === undefined) {
      throw new Error('the picture was not imported');
    }
    expect(asset).toMatchObject({ projectId: SESSION.id });
    expect(await w.frameBytes.read(asset)).toEqual(markedPicture('plain'));
    expect(readableOn(w.files.disk, MARKER)).toEqual(plain);
  });
});
