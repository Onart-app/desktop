import { FrameSidecarSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { fakeImageBytes, must } from '../../testing/index.ts';
import {
  added,
  file,
  OTHER,
  PROJECT,
  setupImport as setup,
  THREAD,
} from '../../testing/import-world.ts';

describe('makeImportFrames', () => {
  it('keeps the bytes as they came under the sanitized name and indexes an imported frame', async () => {
    const s = setup();
    const png = file('My coat.PNG', { width: 1920, height: 1080, alpha: true });

    const result = await s.importFrames({
      projectId: PROJECT.id,
      author: 'user',
      files: [png, file('photo 1.jpeg', { format: 'jpeg', width: 800, height: 1200 })],
    });

    const [first, second] = added(result);
    expect(first).toMatchObject({
      origin: 'imported',
      mode: 'import',
      status: 'active',
      projectId: PROJECT.id,
      threadId: THREAD.id,
      author: 'user',
      width: 1920,
      height: 1080,
      transparent: true,
      parentId: null,
      warnings: [],
      upload: { name: 'My coat.PNG', format: 'png', bytes: png.bytes.length },
    });
    expect(first).not.toHaveProperty('jobId');
    expect(first?.files.image.win).toBe('E:\\out\\My coat.png');
    expect(first?.files.sidecar.win).toBe('E:\\out\\My coat.json');
    expect(second?.files.image.win).toBe('E:\\out\\photo 1.jpg');
    expect(second).toMatchObject({ upload: { format: 'jpeg' }, transparent: false });
    expect(s.files.disk.get('E:\\out\\My coat.png')?.bytes).toEqual(png.bytes);
    expect(first?.key).toBe(first?.imageSha256);
    expect(s.frames.rows).toHaveLength(2);
  });

  it('stores a TIFF, an AVIF and a still GIF as the PNG made of each, and refuses an animated GIF', async () => {
    const s = setup();

    const result = await s.importFrames({
      projectId: PROJECT.id,
      author: 'user',
      files: [
        file('scan.tif', { format: 'tiff', width: 640, height: 480 }),
        file('photo.avif', { format: 'avif', salt: 'b' }),
        file('still.gif', { format: 'gif', salt: 'c' }),
        file('anim.gif', { format: 'gif', animated: true }),
      ],
    });

    const [tiff, avif, gif] = added(result);
    expect(tiff).toMatchObject({
      width: 640,
      height: 480,
      upload: { name: 'scan.tif', format: 'png' },
    });
    expect(tiff?.files.image.win).toBe('E:\\out\\scan.png');
    expect(avif?.files.image.win).toBe('E:\\out\\photo.png');
    expect(gif?.files.image.win).toBe('E:\\out\\still.png');
    expect(result.items.at(-1)).toMatchObject({ kind: 'refused', reason: 'format' });
    expect(s.frames.rows).toHaveLength(3);
  });

  it('writes a sidecar that parses and carries the upload mark', async () => {
    const s = setup();

    const [frame] = added(
      await s.importFrames({ projectId: PROJECT.id, author: 'user', files: [file('a.png')] }),
    );

    const sidecar = s.files.disk.get('E:\\out\\a.json')?.text ?? '';
    const parsed = FrameSidecarSchema.parse(JSON.parse(sidecar));
    expect(parsed).toMatchObject({ origin: 'imported', id: frame?.id, upload: { name: 'a.png' } });
  });

  it('makes one import turn per call, publishes turn.created once and frame.created per frame', async () => {
    const s = setup();

    const result = await s.importFrames({
      projectId: PROJECT.id,
      author: 'agent:fern',
      files: [file('a.png', { salt: '1' }), file('b.png', { salt: '2' })],
    });

    expect(s.turns.rows).toEqual([
      {
        kind: 'import',
        id: result.turnId,
        projectId: PROJECT.id,
        threadId: THREAD.id,
        author: 'agent:fern',
        createdAt: '2026-10-18T12:00:00.000Z',
      },
    ]);
    expect(added(result).every((frame) => frame.turnId === result.turnId)).toBe(true);
    expect(s.bus.events.map((event) => event.type)).toEqual([
      'turn.created',
      'frame.created',
      'frame.created',
    ]);
  });

  it('ensures the main thread when the call names none, and uses a named thread of the project', async () => {
    const s = setup();
    s.threads.rows.length = 0;

    const first = await s.importFrames({
      projectId: PROJECT.id,
      author: 'user',
      files: [file('a.png')],
    });
    expect(s.threads.rows.map((thread) => thread.slug)).toEqual(['main']);
    const named = must(s.threads.rows[0]);
    expect(added(first).map((frame) => frame.threadId)).toEqual([named.id]);

    const second = await s.importFrames({
      projectId: PROJECT.id,
      threadId: named.id,
      author: 'user',
      files: [file('b.png', { salt: 'b' })],
    });
    expect(added(second).map((frame) => frame.threadId)).toEqual([named.id]);
  });

  describe('dedupe by the bytes', () => {
    it('answers the existing frame for the same bytes twice in one call: one file, one frame', async () => {
      const s = setup();
      const bytes = fakeImageBytes({ salt: 'same' });

      const result = await s.importFrames({
        projectId: PROJECT.id,
        author: 'user',
        files: [
          { name: 'a.png', bytes },
          { name: 'b.png', bytes },
        ],
      });

      expect(result.items.map((item) => item.kind)).toEqual(['added', 'existing']);
      const ids = result.items.flatMap((item) => (item.kind === 'refused' ? [] : [item.frame.id]));
      expect(ids).toHaveLength(2);
      expect(new Set(ids).size).toBe(1);
      expect(s.frames.rows).toHaveLength(1);
      expect([...s.files.disk.keys()].filter((path) => path.endsWith('.png'))).toEqual([
        'E:\\out\\a.png',
      ]);
    });

    it('answers the existing frame in a second call and makes no turn for it', async () => {
      const s = setup();
      const bytes = fakeImageBytes({ salt: 'same' });
      await s.importFrames({
        projectId: PROJECT.id,
        author: 'user',
        files: [{ name: 'a.png', bytes }],
      });
      s.bus.events.length = 0;

      const again = await s.importFrames({
        projectId: PROJECT.id,
        author: 'user',
        files: [{ name: 'copy.png', bytes }],
      });

      expect(again.turnId).toBeNull();
      expect(again.items).toEqual([
        { kind: 'existing', name: 'copy.png', frame: s.frames.rows[0] },
      ]);
      expect(s.turns.rows).toHaveLength(1);
      expect(s.bus.events).toEqual([]);
    });

    it('does not count a trashed copy: a new frame takes the name with _v2', async () => {
      const s = setup();
      const bytes = fakeImageBytes({ salt: 'same' });
      await s.importFrames({
        projectId: PROJECT.id,
        author: 'user',
        files: [{ name: 'a.png', bytes }],
      });
      const [old] = s.frames.rows;
      if (old === undefined) {
        throw new Error('no frame');
      }
      s.frames.update({ ...old, status: 'trashed' });

      const again = await s.importFrames({
        projectId: PROJECT.id,
        author: 'user',
        files: [{ name: 'a.png', bytes }],
      });

      const [fresh] = added(again);
      expect(fresh?.id).not.toBe(old.id);
      expect(fresh?.files.image.win).toBe('E:\\out\\a_v2.png');
      expect(s.frames.rows).toHaveLength(2);
    });

    it('is per project: the same bytes into another project is a new frame', async () => {
      const s = setup();
      const bytes = fakeImageBytes({ salt: 'same' });
      await s.importFrames({
        projectId: PROJECT.id,
        author: 'user',
        files: [{ name: 'a.png', bytes }],
      });
      s.threads.insert({ ...THREAD, id: 'thr_bbbbbbbbbb', projectId: OTHER.id });

      const result = await s.importFrames({
        projectId: OTHER.id,
        author: 'user',
        files: [{ name: 'a.png', bytes }],
      });

      expect(result.items.map((item) => item.kind)).toEqual(['added']);
    });
  });

  describe('names', () => {
    it('versions a clash with a frame of the project and with a file on disk', async () => {
      const s = setup();
      s.files.addImage('E:\\out\\b.png', {
        sha256: 'e'.repeat(64),
        format: 'png',
        width: 1,
        height: 1,
      });
      s.files.disk.set('E:\\out\\c.json', { text: '{}' });

      const result = await s.importFrames({
        projectId: PROJECT.id,
        author: 'user',
        files: [
          file('a.png', { salt: '1' }),
          file('a.jpg', { salt: '2', format: 'jpeg' }),
          file('b.png', { salt: '3' }),
          file('c.png', { salt: '4' }),
        ],
      });

      expect(added(result).map((frame) => frame.files.image.win)).toEqual([
        'E:\\out\\a.png',
        'E:\\out\\a_v2.jpg',
        'E:\\out\\b_v2.png',
        'E:\\out\\c_v2.png',
      ]);
    });

    it('versions a clash with the base name of a generated frame', async () => {
      const s = setup();
      s.frames.insert({
        origin: 'generated',
        id: 'frm_0000000099',
        projectId: PROJECT.id,
        threadId: THREAD.id,
        files: {
          image: { win: 'E:\\out\\topic_m_s1.png', wsl: '/mnt/e/out/topic_m_s1.png' },
          sidecar: { win: 'E:\\out\\topic_m_s1.json', wsl: '/mnt/e/out/topic_m_s1.json' },
        },
        status: 'active',
      } as never);

      const [frame] = added(
        await s.importFrames({
          projectId: PROJECT.id,
          author: 'user',
          files: [file('topic_m_s1.png')],
        }),
      );

      expect(frame?.files.image.win).toBe('E:\\out\\topic_m_s1_v2.png');
    });
  });

  describe('refusals', () => {
    it('refuse per file by reason and do not stop the others', async () => {
      const s = setup();

      const result = await s.importFrames({
        projectId: PROJECT.id,
        author: 'user',
        files: [
          file('anim.png', { format: 'webp', animated: true }),
          file('a.heic', { format: 'heic' }),
          file('broken.png', { broken: true }),
          file('huge.png', { huge: true }),
          file('ok.png'),
        ],
      });

      expect(
        result.items.map((item) => (item.kind === 'refused' ? item.reason : item.kind)),
      ).toEqual(['format', 'format', 'unreadable', 'too-large', 'added']);
      expect(s.frames.rows).toHaveLength(1);
      expect(result.turnId).not.toBeNull();
    });

    it('make no turn and no event when every file is refused or already there', async () => {
      const s = setup();

      const result = await s.importFrames({
        projectId: PROJECT.id,
        author: 'user',
        files: [file('a.heic', { format: 'heic' }), file('b.png', { broken: true })],
      });

      expect(result).toEqual({
        turnId: null,
        items: [
          { kind: 'refused', name: 'a.heic', reason: 'format' },
          { kind: 'refused', name: 'b.png', reason: 'unreadable' },
        ],
      });
      expect(s.turns.rows).toEqual([]);
      expect(s.bus.events.filter((event) => event.type !== 'thread.created')).toEqual([]);
    });
  });

  it('keeps the earlier items when a later file cannot be written (nothing is deleted)', async () => {
    const s = setup();
    const writeBytes = s.files.writeBytes.bind(s.files);
    let writes = 0;
    s.files.writeBytes = async (path, bytes) => {
      writes += 1;
      if (writes === 2) {
        throw new Error('disk full');
      }
      await writeBytes(path, bytes);
    };

    await expect(
      s.importFrames({
        projectId: PROJECT.id,
        author: 'user',
        files: [file('a.png', { salt: '1' }), file('b.png', { salt: '2' })],
      }),
    ).rejects.toThrow('disk full');

    expect(s.frames.rows.map((frame) => frame.files.image.win)).toEqual(['E:\\out\\a.png']);
    expect(s.files.disk.has('E:\\out\\a.png')).toBe(true);
  });
});
