import { FrameSidecarSchema, MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  fakeImageBytes,
  makeFixedClock,
  makeMemoryFrameFiles,
  makeMemoryFrames,
  makeSequentialIds,
} from '../../testing/index.ts';
import { markedJob, SESSION_THREAD, setupSession } from '../../testing/session-world.ts';
import { SESSION } from '../../testing/move-world.ts';
import { makeFrameLock } from './frame-lock.ts';
import { makeSaveFrame } from './save-frame.ts';

import type { Author, Project, ResolvedJob, Thread } from '@onart/contracts';

const PROJECT: Project = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
};
const THREAD: Thread = {
  id: 'thr_aaaaaaaaaa',
  projectId: PROJECT.id,
  slug: 'red-scarf',
  createdAt: '2026-10-16T11:00:00.000Z',
};

const job = (over: Partial<ResolvedJob>): ResolvedJob => ({
  jobId: 'job_aaaaaaaaaa',
  model: 'qwen-image-2.1',
  adapterVersion: '1.0.0',
  mode: 't2i',
  profile: 'standard',
  prompt: 'a coin',
  promptResolved: 'a coin',
  negative: '',
  seed: 201,
  width: 512,
  height: 512,
  steps: 10,
  cfg: 1,
  transparent: false,
  refs: [],
  loras: [],
  ...over,
});

const OTHER_THREAD: Thread = { ...THREAD, id: 'thr_bbbbbbbbbb', slug: 'second' };

const setup = (lock = makeFrameLock()) => {
  const files = makeMemoryFrameFiles();
  const frames = makeMemoryFrames();
  const save = makeSaveFrame({
    frames,
    files,
    ids: makeSequentialIds(),
    clock: makeFixedClock('2026-10-16T12:00:00.000Z'),
    lock,
  });
  let n = 0;
  return {
    files,
    frames,
    run: async (
      resolved: ResolvedJob,
      thread: Thread = THREAD,
      extra: {
        origin?: 'imported';
        baseName?: string;
        author?: Author;
        engineFlags?: readonly string[];
      } = {},
      drawn = { width: 512, height: 512 },
    ) => {
      n += 1;
      const outputPath = `E:\\engine\\out_${String(n)}.png`;
      files.addImage(outputPath, { sha256: String(n).repeat(64), format: 'png', ...drawn });
      return save({
        job: resolved,
        key: String(n).repeat(64),
        project: PROJECT,
        thread,
        turnId: 'trn_aaaaaaaaaa',
        author: 'user',
        short: 'qwen21',
        engineVersion: 'fake 1',
        warnings: [],
        timings: { queueMs: 0, runMs: 1 },
        outputPath,
        ...extra,
      });
    },
  };
};

describe('saveFrame names', () => {
  it('puts the profile in the name: a sketch and a standard frame of one seed do not clash', async () => {
    const { run } = setup();

    const sketch = await run(job({ profile: 'sketch' }));
    const standard = await run(job({ profile: 'standard' }));

    expect(sketch.files.image.win).toBe('E:\\out\\red-scarf_qwen21_sketch_s201.png');
    expect(standard.files.image.win).toBe('E:\\out\\red-scarf_qwen21_standard_s201.png');
  });

  it('takes the topic from the job, keeps it and the frame it repeats in the sidecar, and still versions a clash', async () => {
    const { run, files } = setup();

    const first = await run(job({ topic: 'coin-study', profile: 'sketch', of: 'frm_aaaaaaaaaa' }));
    const second = await run(job({ topic: 'coin-study', profile: 'sketch' }));

    expect(first).toMatchObject({ topic: 'coin-study', of: 'frm_aaaaaaaaaa' });
    expect(first.files.image.win).toBe('E:\\out\\coin-study_qwen21_sketch_s201.png');
    expect(second.files.image.win).toBe('E:\\out\\coin-study_qwen21_sketch_s201_v2.png');
    const sidecar = files.disk.get('E:\\out\\coin-study_qwen21_sketch_s201.json')?.text;
    expect(JSON.parse(sidecar ?? '{}')).toMatchObject({
      topic: 'coin-study',
      profile: 'sketch',
      of: 'frm_aaaaaaaaaa',
    });
  });

  it('records the engine flags a frame was made with, and writes nothing when there were none', async () => {
    const { run, files } = setup();

    await run(job({ seed: 1 }), THREAD, { engineFlags: ['--force-fp32'] });
    await run(job({ seed: 2 }), THREAD, { engineFlags: [] });

    const sidecars = [...files.disk.values()].map((file) => file.text ?? '');
    expect(sidecars.filter((text) => text.includes('"engineFlags"'))).toHaveLength(1);
    expect(sidecars.find((text) => text.includes('"seed": 1'))).toContain('--force-fp32');
  });

  it('leaves topic out of the frame when the request named none', async () => {
    const { run } = setup();

    expect(await run(job({}))).not.toHaveProperty('topic');
  });

  it('files a frame straight in the project root, with no folder of its conversation', async () => {
    const { run, files } = setup();

    const frame = await run(job({}));

    expect(frame.files.image).toEqual({
      win: 'E:\\out\\red-scarf_qwen21_standard_s201.png',
      wsl: '/mnt/e/out/red-scarf_qwen21_standard_s201.png',
    });
    expect(frame.files.sidecar.win).toBe('E:\\out\\red-scarf_qwen21_standard_s201.json');
    expect(frame.threadId).toBe(THREAD.id);
    expect([...files.disk.keys()].sort()).toEqual([
      'E:\\out\\red-scarf_qwen21_standard_s201.json',
      'E:\\out\\red-scarf_qwen21_standard_s201.png',
    ]);
  });

  it('keeps a name unique per project: another conversation with the same name gets _v2', async () => {
    const { run } = setup();

    const first = await run(job({ topic: 'coin' }), THREAD);
    const second = await run(job({ topic: 'coin' }), OTHER_THREAD);

    expect(first.files.image.win).toBe('E:\\out\\coin_qwen21_standard_s201.png');
    expect(second.files.image.win).toBe('E:\\out\\coin_qwen21_standard_s201_v2.png');
    expect(second.threadId).toBe(OTHER_THREAD.id);
  });

  it('leaves an old frame in its thread folder where it is, and never reuses its name', async () => {
    const { run, files, frames } = setup();
    const oldImage = 'E:\\out\\red-scarf\\red-scarf_qwen21_standard_s7.png';
    const oldSidecar = 'E:\\out\\red-scarf\\red-scarf_qwen21_standard_s7.json';
    files.addImage(oldImage, { sha256: 'a'.repeat(64), format: 'png', width: 512, height: 512 });
    files.disk.set(oldSidecar, { text: '{}' });
    const old = await run(job({ seed: 7 }));
    // an earlier release filed it in the conversation's folder
    files.disk.delete(old.files.image.win);
    files.disk.delete(old.files.sidecar.win);
    frames.update({
      ...old,
      files: { image: pathPairFromWindows(oldImage), sidecar: pathPairFromWindows(oldSidecar) },
    });

    const fresh = await run(job({ seed: 7 }));

    expect(frames.rows[0]?.files.image.win).toBe(oldImage);
    expect(files.disk.has(oldImage)).toBe(true);
    expect(fresh.files.image.win).toBe('E:\\out\\red-scarf_qwen21_standard_s7_v2.png');
  });

  it('does not overwrite a file that is in the root already', async () => {
    const { run, files } = setup();
    files.disk.set('E:\\out\\red-scarf_qwen21_standard_s201.png', {
      text: 'the user put this here',
    });

    const frame = await run(job({}));

    expect(frame.files.image.win).toBe('E:\\out\\red-scarf_qwen21_standard_s201_v2.png');
    expect(files.disk.get('E:\\out\\red-scarf_qwen21_standard_s201.png')?.text).toBe(
      'the user put this here',
    );
  });

  it('does not overwrite a lone .json in the root: the name counts as taken', async () => {
    const { run, files } = setup();
    files.disk.set('E:\\out\\red-scarf_qwen21_standard_s201.json', { text: '{"mine":true}' });

    const frame = await run(job({}));

    expect(frame.files.image.win).toBe('E:\\out\\red-scarf_qwen21_standard_s201_v2.png');
    expect(files.disk.get('E:\\out\\red-scarf_qwen21_standard_s201.json')?.text).toBe(
      '{"mine":true}',
    );
  });
});

describe('saveFrame for a child of an imported picture', () => {
  it('writes the imported variant: mode, parent and job, and none of the generation fields', async () => {
    const { run, files } = setup();

    const frame = await run(
      job({ mode: 'upscale-2048', parentId: 'frm_dddddddddd', width: 512, height: 512 }),
      THREAD,
      { origin: 'imported', baseName: 'Photo 1_2048' },
    );

    expect(frame).toMatchObject({
      origin: 'imported',
      mode: 'upscale-2048',
      parentId: 'frm_dddddddddd',
      jobId: 'job_aaaaaaaaaa',
      status: 'active',
      transparent: false,
    });
    for (const key of ['model', 'prompt', 'seed', 'steps', 'refs', 'loras', 'timings']) {
      expect(frame).not.toHaveProperty(key);
    }
    expect(frame.files.image.win).toBe('E:\\out\\Photo 1_2048.png');
    const sidecar: unknown = JSON.parse(files.disk.get('E:\\out\\Photo 1_2048.json')?.text ?? '{}');
    expect(FrameSidecarSchema.parse(sidecar)).toMatchObject({ origin: 'imported' });
  });

  it('still writes a generated sidecar by default, with origin generated', async () => {
    const { run, files } = setup();

    const frame = await run(job({}));

    expect(frame.origin).toBe('generated');
    expect(JSON.parse(files.disk.get(frame.files.sidecar.win)?.text ?? '{}')).toMatchObject({
      origin: 'generated',
      model: 'qwen-image-2.1',
    });
  });

  it('records the model files of the job in the sidecar, and none for a job without', async () => {
    const { run, files } = setup();
    const modelFiles = { diffusion: { variant: 'int4_convrot', sha256: 'e'.repeat(64) } };

    const withFiles = await run(job({ files: modelFiles }));
    const without = await run(job({ seed: 202 }));

    const read = (path: string): unknown => JSON.parse(files.disk.get(path)?.text ?? '{}');
    const sidecar = FrameSidecarSchema.parse(read(withFiles.files.sidecar.win));
    expect(sidecar).toMatchObject({ origin: 'generated', modelFiles });
    expect(read(without.files.sidecar.win)).not.toHaveProperty('modelFiles');
  });
});

describe('saveFrame for a version of a card', () => {
  const MARKS = { vote: 'like', favorite: true, comment: 'keep' } as const;

  /** A frame by `author` that is its own card, carrying the user's marks, and a version of it by `by`. */
  const versionBy = async (author: Author, by: Author) => {
    const world = setup();
    const root = await world.run(job({}), THREAD, { author });
    world.frames.update({ ...root, ...MARKS });
    const version = await world.run(job({ seed: 202, cardId: root.id }), THREAD, { author: by });
    return { ...world, root, version };
  };

  it.each([
    ['user', 'user', true],
    ['agent:fern', 'user', true],
    ['agent:fern', 'agent:other', true],
    ['user', 'agent:fern', false],
  ] as const)(
    'on a card whose main was made by %s, a version by %s takes the main: %s',
    async (author, by, main) => {
      const { frames, root, version } = await versionBy(author, by);

      expect(version).toMatchObject({ cardId: root.id, versionCount: 2 });
      expect(version.main !== false).toBe(main);
      expect(frames.findById(root.id)?.main !== false).toBe(!main);
    },
  );

  it('hands the marks of the main it replaces to the new one, in the frame that is announced', async () => {
    const { frames, root, version } = await versionBy('user', 'user');

    expect(version).toMatchObject(MARKS);
    expect(frames.findById(root.id)).toMatchObject({ main: false, comment: null });
    expect(frames.findById(root.id)).not.toHaveProperty('vote');
  });

  it('keeps the marks on the user’s main when an agent’s version waits in the history', async () => {
    const { frames, root, version } = await versionBy('user', 'agent:fern');

    expect(version).toMatchObject({ main: false, comment: null });
    expect(version).not.toHaveProperty('vote');
    expect(frames.findById(root.id)).toMatchObject(MARKS);
  });

  it('keeps the card the user’s after he makes an agent’s version its main: the next agent’s version waits too', async () => {
    const { frames, run, root, version } = await versionBy('user', 'agent:fern');
    frames.setMain(version.id);

    const next = await run(job({ seed: 303, cardId: root.id }), THREAD, { author: 'agent:fern' });

    expect(next).toMatchObject({ main: false });
    expect(frames.findById(version.id)).not.toHaveProperty('main');
  });

  it('writes the same sidecar for a version: the card is an index field', async () => {
    const { files, version } = await versionBy('user', 'user');

    const sidecar = JSON.parse(files.disk.get(version.files.sidecar.win)?.text ?? '{}') as object;
    expect(sidecar).not.toHaveProperty('cardId');
    expect(sidecar).not.toHaveProperty('main');
  });

  it('inserts under the frame actions’ lock: a version waits for an act that holds it', async () => {
    const lock = makeFrameLock();
    const { run, frames } = setup(lock);
    const root = await run(job({}));
    let release: () => void = () => undefined;
    const held = lock(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );

    const saving = run(job({ seed: 202, cardId: root.id }));
    for (let hop = 0; hop < 20; hop += 1) {
      await Promise.resolve();
    }
    expect(frames.rows).toHaveLength(1);

    release();
    await held;
    expect((await saving).cardId).toBe(root.id);
    expect(frames.rows).toHaveLength(2);
  });
});

describe('saveFrame when the filing fails', () => {
  const OUTPUT = 'E:\\engine\\out_1.png';

  it('leaves the engine’s file where it is when it cannot be read, and puts nothing in the project', async () => {
    const { run, files, frames } = setup();
    files.inspect = () => Promise.reject(new Error('not a picture'));

    await expect(run(job({}))).rejects.toMatchObject({ code: 'ENGINE_FAILED' });

    expect([...files.disk.keys()]).toEqual([OUTPUT]);
    expect(frames.rows).toEqual([]);
  });

  it('puts the PNG back and removes the sidecar it wrote when the frame cannot be stored', async () => {
    const { run, files, frames } = setup();
    frames.insert = () => {
      throw new Error('database or disk full');
    };

    await expect(run(job({}))).rejects.toThrow('database or disk full');

    expect([...files.disk.keys()]).toEqual([OUTPUT]);
  });

  it('leaves a sidecar it did not write when the name turned out taken', async () => {
    const { run, files } = setup();
    const write = files.writeText.bind(files);
    let theirs = '';
    files.writeText = async (path, text) => {
      await write(path, text); // another writer took the name after it was picked
      theirs = path;
      throw new Error('already exists');
    };

    await expect(run(job({}))).rejects.toThrow('already exists');

    expect([...files.disk.keys()].sort()).toEqual([OUTPUT, theirs].sort());
  });

  it('puts the PNG back when the sidecar cannot be written', async () => {
    const { run, files } = setup();
    files.writeText = () => Promise.reject(new Error('locked'));

    await expect(run(job({}))).rejects.toThrow('locked');

    expect([...files.disk.keys()]).toEqual([OUTPUT]);
  });
});

describe('saveFrame cuts the engine’s drawn box to the frame’s exact size', () => {
  const draw = { width: 512, height: 304, left: 0, top: 2 };

  it('crops a picture that measures the draw box, and records the exact size with no warning', async () => {
    const { run, files } = setup();

    const frame = await run(job({ width: 500, height: 300, draw }), THREAD, {}, draw);

    expect(frame).toMatchObject({ width: 500, height: 300, warnings: [] });
    expect(files.disk.get(frame.files.image.win)?.info).toMatchObject({ width: 500, height: 300 });
    expect([...files.disk.keys()].some((path) => path.includes('engine'))).toBe(false);
  });

  it('files a picture of the frame’s own size as it is, byte for byte', async () => {
    const { run, files } = setup();

    const frame = await run(
      job({ width: 500, height: 300, draw }),
      THREAD,
      {},
      { width: 500, height: 300 },
    );

    expect(frame).toMatchObject({ width: 500, height: 300, warnings: [] });
    expect(files.disk.get(frame.files.image.win)?.info?.sha256).toBe('1'.repeat(64));
  });

  it('leaves a base scaled into its box alone: the adapter gave the base’s size back', async () => {
    const { run } = setup();
    const scaled = { ...draw, top: 0, scaled: true as const };

    const frame = await run(
      job({ width: 1500, height: 1000, draw: scaled }),
      THREAD,
      {},
      { width: 1500, height: 1000 },
    );

    expect(frame).toMatchObject({ width: 1500, height: 1000, warnings: [] });
  });

  it('files any other size with the size warning, as before', async () => {
    const { run } = setup();

    const frame = await run(
      job({ width: 500, height: 300, draw }),
      THREAD,
      {},
      { width: 640, height: 480 },
    );

    expect(frame).toMatchObject({ width: 640, height: 480 });
    expect(frame.warnings).toEqual([expect.stringContaining('The engine wrote 640×480')]);
  });

  it('crops the bytes of a session picture too', async () => {
    const w = setupSession();
    w.threads.insert(SESSION_THREAD);

    const frame = await w.saveFrame({
      job: markedJob({ width: 500, height: 300, draw }),
      key: 'k'.repeat(64),
      project: SESSION,
      thread: SESSION_THREAD,
      turnId: 'trn_ssssssssss',
      author: 'user',
      short: 'fake',
      engineVersion: 'fake 1',
      warnings: [],
      timings: { queueMs: 0, runMs: 1 },
      bytes: fakeImageBytes({ width: 512, height: 304 }),
    });

    expect(frame).toMatchObject({ width: 500, height: 300, warnings: [] });
  });
});
