import { describe, expect, it } from 'vitest';

import { makeMemoryFrameFiles, makeMemoryFrames } from '../../testing/index.ts';
import { makeGetFrame } from './get-frame.ts';
import { makeGetPreview } from './get-preview.ts';

import type { ImageResizer, ResizeRequest } from './ports.ts';
import type { Frame } from '@onart/contracts';

const THUMBS = 'E:\\data\\cache\\thumbs';
const FRAME = {
  id: 'frm_0000000001',
  files: {
    image: {
      win: 'E:\\out\\t\\red-scarf_qwen21_s201.png',
      wsl: '/mnt/e/out/t/red-scarf_qwen21_s201.png',
    },
    sidecar: {
      win: 'E:\\out\\t\\red-scarf_qwen21_s201.json',
      wsl: '/mnt/e/out/t/red-scarf_qwen21_s201.json',
    },
  },
} as unknown as Frame;

/** A resizer that "writes" into the memory disk after `gate` resolves and counts what it does. */
const setup = () => {
  const files = makeMemoryFrameFiles();
  const frames = makeMemoryFrames();
  frames.insert({
    ...FRAME,
    key: 'k'.repeat(64),
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
  });
  const calls: ResizeRequest[] = [];
  let active = 0;
  let peak = 0;
  const control = { gate: Promise.resolve(), fail: false };
  const resizer: ImageResizer = {
    toWebp: async (request) => {
      calls.push(request);
      active += 1;
      peak = Math.max(peak, active);
      try {
        await control.gate;
        if (control.fail) {
          throw new Error('decode failed');
        }
        files.disk.set(request.target, { text: 'webp' });
      } finally {
        active -= 1;
      }
    },
  };
  const getPreview = makeGetPreview({
    getFrame: makeGetFrame({ frames }),
    files,
    resizer,
    thumbsDir: THUMBS,
  });
  return { files, frames, calls, control, getPreview, peak: () => peak };
};

describe('makeGetPreview', () => {
  it('answers NOT_FOUND for a purged frame and encodes nothing', async () => {
    const { calls, frames, files, getPreview } = setup();
    const [row] = frames.rows;
    if (row === undefined) {
      throw new Error('a frame expected');
    }
    frames.update({ ...row, status: 'purged' });

    await expect(getPreview({ id: 'frm_0000000001', size: 256 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(calls).toEqual([]);
    expect(files.disk.size).toBe(0);
  });

  it('encodes the frame PNG into <thumbs>\\<id>_<size>.webp and names it after the frame', async () => {
    const { calls, getPreview } = setup();

    const preview = await getPreview({ id: 'frm_0000000001', size: 768 });

    expect(preview).toEqual({
      path: `${THUMBS}\\frm_0000000001_768.webp`,
      name: 'red-scarf_qwen21_s201.webp',
    });
    expect(calls).toEqual([{ source: FRAME.files.image.win, target: preview.path, longSide: 768 }]);
  });

  it.each([
    ['Photo 1.jpg', 'Photo 1.webp'],
    ['Photo.JPEG', 'Photo.webp'],
    ['shot.webp', 'shot.webp'],
  ])('names the preview of an imported %s after it', async (file, name) => {
    const { frames, getPreview } = setup();
    frames.insert({
      origin: 'imported',
      id: 'frm_0000000002',
      key: 'j'.repeat(64),
      projectId: 'prj_aaaaaaaaaa',
      threadId: 'thr_aaaaaaaaaa',
      files: {
        image: { win: `E:\\out\\${file}`, wsl: `/mnt/e/out/${file}` },
        sidecar: { win: 'E:\\out\\x.json', wsl: '/mnt/e/out/x.json' },
      },
    } as unknown as Frame);

    expect((await getPreview({ id: 'frm_0000000002', size: 768 })).name).toBe(name);
  });

  it('reads a repeat from the cache without encoding', async () => {
    const { calls, getPreview } = setup();

    const first = await getPreview({ id: 'frm_0000000001', size: 256 });
    const second = await getPreview({ id: 'frm_0000000001', size: 256 });

    expect(second).toEqual(first);
    expect(calls).toHaveLength(1);
  });

  it('keeps one cache file per size', async () => {
    const { calls, getPreview } = setup();

    await getPreview({ id: 'frm_0000000001', size: 256 });
    await getPreview({ id: 'frm_0000000001', size: 1600 });

    expect(calls.map((call) => call.longSide)).toEqual([256, 1600]);
  });

  it('shares one encode between parallel requests for the same preview', async () => {
    const { calls, control, getPreview } = setup();
    let open: () => void = () => undefined;
    control.gate = new Promise<void>((resolve) => {
      open = resolve;
    });

    const all = Promise.all([
      getPreview({ id: 'frm_0000000001', size: 256 }),
      getPreview({ id: 'frm_0000000001', size: 256 }),
      getPreview({ id: 'frm_0000000001', size: 256 }),
    ]);
    open();
    const previews = await all;

    expect(calls).toHaveLength(1);
    expect(new Set(previews.map((preview) => preview.path)).size).toBe(1);
  });

  it('runs at most two encodes at a time and finishes them all', async () => {
    const files = makeMemoryFrameFiles();
    const frames = makeMemoryFrames();
    for (let n = 1; n <= 6; n += 1) {
      const id = `frm_000000000${String(n)}` as Frame['id'];
      frames.insert({
        ...FRAME,
        id,
        key: String(n).repeat(64),
        projectId: 'prj_aaaaaaaaaa',
        threadId: 'thr_aaaaaaaaaa',
        files: { ...FRAME.files, image: { win: `E:\\out\\t\\f${String(n)}.png`, wsl: '/x' } },
      });
    }
    let active = 0;
    let peak = 0;
    let done = 0;
    const getPreview = makeGetPreview({
      getFrame: makeGetFrame({ frames }),
      files,
      thumbsDir: THUMBS,
      resizer: {
        toWebp: async ({ target }) => {
          active += 1;
          peak = Math.max(peak, active);
          await new Promise((resolve) => setTimeout(resolve, 5));
          files.disk.set(target, { text: 'webp' });
          active -= 1;
          done += 1;
        },
      },
    });

    await Promise.all(
      [1, 2, 3, 4, 5, 6].map((n) =>
        getPreview({ id: `frm_000000000${String(n)}` as Frame['id'], size: 256 }),
      ),
    );

    expect(done).toBe(6);
    expect(peak).toBe(2);
  });

  it('does not cache a failed encode: the next request tries again', async () => {
    const { calls, control, getPreview } = setup();
    control.fail = true;

    await expect(getPreview({ id: 'frm_0000000001', size: 256 })).rejects.toThrow('decode failed');
    control.fail = false;
    await getPreview({ id: 'frm_0000000001', size: 256 });

    expect(calls).toHaveLength(2);
  });

  it('answers NOT_FOUND for an unknown frame and encodes nothing', async () => {
    const { calls, getPreview } = setup();

    await expect(getPreview({ id: 'frm_0000000099', size: 256 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(calls).toHaveLength(0);
  });
});
