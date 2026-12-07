import { describe, expect, it } from 'vitest';

import { makeMemoryFrames, makeMemoryProjects, makeMemoryWorkspaces } from '../../testing/index.ts';
import { makeExportFrame } from './export-frame.ts';
import { makeFrameBytes } from './frame-bytes.ts';
import { makeGetFrame } from './get-frame.ts';
import { makeRevealFrame } from './reveal-frame.ts';

import type { FileRevealer, ImageTranscoder } from './ports.ts';
import type { Frame } from '@onart/contracts';

const PATH = 'E:\\out\\t\\red-scarf_qwen21_s201.png';
const FRAME = {
  origin: 'generated',
  id: 'frm_0000000001',
  key: 'k'.repeat(64),
  projectId: 'prj_aaaaaaaaaa',
  threadId: 'thr_aaaaaaaaaa',
  prompt: 'p',
  negative: '',
  seed: 1,
  model: 'm',
  profile: 'draft',
  steps: 8,
  cfg: 1,
  width: 8,
  height: 8,
  files: { image: { win: PATH, wsl: '/mnt/e/out/t/red-scarf_qwen21_s201.png' } },
} as unknown as Frame;

const PNG = Uint8Array.of(
  ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  ...[0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82],
);

const setup = () => {
  const frames = makeMemoryFrames();
  frames.insert(FRAME);
  const getFrame = makeGetFrame({ frames });
  const reads: string[] = [];
  const transcodes: unknown[] = [];
  const transcoder: ImageTranscoder = {
    read: (source) => {
      reads.push(source);
      return Promise.resolve(PNG);
    },
    transcode: (input) => {
      transcodes.push(input);
      return Promise.resolve(new TextEncoder().encode(input.format));
    },
  };
  const projects = makeMemoryProjects();
  const workspaces = makeMemoryWorkspaces();
  // no project here belongs to the session: its sealed files are never asked for
  const session = { read: () => Promise.reject(new Error('no session picture here')) };
  const frameBytes = makeFrameBytes({ transcoder, projects, workspaces, session });
  const revealed: string[] = [];
  const revealer: FileRevealer = {
    reveal: (path) => {
      revealed.push(path);
      return Promise.resolve();
    },
  };
  return {
    frames,
    reads,
    transcodes,
    revealed,
    exportFrame: makeExportFrame({ getFrame, transcoder, frameBytes }),
    revealFrame: makeRevealFrame({ getFrame, revealer, projects, workspaces }),
  };
};

const imported = (path: string): Frame =>
  ({
    origin: 'imported',
    id: 'frm_0000000002',
    key: 'j'.repeat(64),
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    mode: 'import',
    width: 8,
    height: 8,
    files: { image: { win: path, wsl: '/mnt/e/out/x' } },
  }) as unknown as Frame;

describe('makeExportFrame of an imported frame', () => {
  const run = async (path: string, format: 'png' | 'jpeg' | 'webp') => {
    const s = setup();
    const frame = imported(path);
    s.frames.insert(frame);
    const out = await s.exportFrame({ id: frame.id, format });
    return { s, out };
  };

  it('PNG of a stored PNG: the stored bytes as they are, with no onart chunk', async () => {
    const { s, out } = await run('E:\\out\\mine.png', 'png');

    expect(out.bytes).toEqual(PNG);
    expect(s.reads).toEqual(['E:\\out\\mine.png']);
    expect(s.transcodes).toEqual([]);
    expect(out.name).toBe('mine.png');
  });

  it('PNG of a stored JPEG or WebP: a transcode to PNG (what the clipboard needs)', async () => {
    for (const [path, name] of [
      ['E:\\out\\photo.jpg', 'photo.png'],
      ['E:\\out\\photo.webp', 'photo.png'],
    ] as const) {
      const { s, out } = await run(path, 'png');
      expect(s.transcodes).toEqual([{ source: PNG, format: 'png' }]);
      expect(s.reads).toEqual([path]);
      expect(out.contentType).toBe('image/png');
      expect(out.name).toBe(name);
    }
  });

  it('the format it already is: the stored bytes, no transcode', async () => {
    const jpeg = await run('E:\\out\\photo.jpg', 'jpeg');
    expect(jpeg.s.transcodes).toEqual([]);
    expect(jpeg.out.name).toBe('photo.jpg');
    const webp = await run('E:\\out\\photo.webp', 'webp');
    expect(webp.s.transcodes).toEqual([]);
    expect(webp.out.contentType).toBe('image/webp');
  });

  it('another format: a transcode', async () => {
    const { s, out } = await run('E:\\out\\mine.png', 'jpeg');

    expect(s.transcodes).toEqual([{ source: PNG, format: 'jpeg' }]);
    expect(out.name).toBe('mine.jpg');
  });
});

describe('makeExportFrame', () => {
  it('PNG: the stored bytes plus the onart chunk, read from the row path', async () => {
    const s = setup();

    const out = await s.exportFrame({ id: FRAME.id, format: 'png' });

    expect(s.reads).toEqual([PATH]);
    expect(s.transcodes).toEqual([]);
    expect(out.contentType).toBe('image/png');
    expect(out.name).toBe('red-scarf_qwen21_s201.png');
    expect(new TextDecoder('latin1').decode(out.bytes)).toContain('iTXtonart\0');
    expect(out.bytes.length).toBeGreaterThan(PNG.length);
  });

  it.each([
    ['jpeg', 'image/jpeg', 'red-scarf_qwen21_s201.jpg'],
    ['webp', 'image/webp', 'red-scarf_qwen21_s201.webp'],
  ] as const)(
    '%s: transcoded from the bytes of the row path, named with the right extension',
    async (format, type, name) => {
      const s = setup();

      const out = await s.exportFrame({ id: FRAME.id, format });

      expect(s.reads).toEqual([PATH]);
      expect(s.transcodes).toEqual([{ source: PNG, format }]);
      expect(out).toMatchObject({ contentType: type, name });
    },
  );

  it('is NOT_FOUND for an unknown frame', async () => {
    await expect(
      setup().exportFrame({ id: 'frm_0000000002', format: 'png' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('makeRevealFrame', () => {
  it('reveals the path of the frame row and returns it', async () => {
    const s = setup();

    const out = await s.revealFrame({ id: FRAME.id });

    expect(s.revealed).toEqual([PATH]);
    expect(out.path.win).toBe(PATH);
  });

  it('is NOT_FOUND for an unknown frame and reveals nothing', async () => {
    const s = setup();

    await expect(s.revealFrame({ id: 'frm_0000000002' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(s.revealed).toEqual([]);
  });
});
