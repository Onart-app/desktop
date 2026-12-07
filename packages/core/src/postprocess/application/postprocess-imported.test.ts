import { AppError, FrameSidecarSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { postProcessKey } from '../../frames/index.ts';
import { must } from '../../testing/index.ts';
import { PROJECT, setup, THREAD } from '../../testing/postprocess-world.ts';

import type { PostProcessOptions } from '../../testing/postprocess-world.ts';
import type { ImportedFrame } from '@onart/contracts';

const rejection = async (promise: Promise<unknown>): Promise<AppError> => {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
};

describe('postprocess.run on an imported source', () => {
  const imported = (over: Partial<ImportedFrame> = {}): ImportedFrame => ({
    origin: 'imported',
    id: 'frm_dddddddddd',
    key: 'd'.repeat(64),
    imageSha256: 'd'.repeat(64),
    projectId: PROJECT.id,
    threadId: THREAD.id,
    turnId: 'trn_dddddddddd',
    author: 'user',
    mode: 'import',
    width: 512,
    height: 384,
    transparent: false,
    parentId: null,
    warnings: [],
    createdAt: '2026-10-16T11:30:00.000Z',
    files: {
      image: { win: 'E:\\out\\Photo 1.jpg', wsl: '/mnt/e/out/Photo 1.jpg' },
      sidecar: { win: 'E:\\out\\Photo 1.json', wsl: '/mnt/e/out/Photo 1.json' },
    },
    upload: { name: 'Photo 1.JPG', format: 'jpeg', bytes: 1234 },
    status: 'active',
    ...over,
  });

  const withSource = (options: PostProcessOptions = {}, over: Partial<ImportedFrame> = {}) => {
    const s = setup(options);
    const frame = imported(over);
    s.frames.insert(frame);
    s.files.addImage(frame.files.image.win, {
      sha256: frame.imageSha256,
      format: 'jpeg',
      width: frame.width,
      height: frame.height,
    });
    return { ...s, frame };
  };

  it('runs 2048 on the first model; the child is imported with mode, parent and job kept', async () => {
    const { submit, settle, frame, frames, jobs } = withSource();

    const result = await submit({ frameId: frame.id, kind: 'upscale-2048' });
    await settle();

    const record = must(jobs.records.at(-1));
    expect(record.job).toMatchObject({ state: 'done', model: 'fake-model', mode: 'upscale-2048' });
    expect(record.postprocess).toMatchObject({
      baseName: 'Photo 1_2048',
      plain: true,
      source: { sha256: frame.imageSha256, width: 512, height: 384 },
    });
    expect(must(frames.rows.at(-1))).toMatchObject({
      origin: 'imported',
      mode: 'upscale-2048',
      parentId: frame.id,
      jobId: result.jobIds[0],
      width: 2048,
      height: 1536,
      status: 'active',
      threadId: THREAD.id,
    });
  });

  it('records no generation fields on the child, files it under the source name and stages the source by its own extension', async () => {
    const { submit, settle, frame, frames, engine, files } = withSource();

    await submit({ frameId: frame.id, kind: 'upscale-2048' });
    await settle();

    const child = must(frames.rows.at(-1));
    expect(Object.keys(child)).not.toEqual(expect.arrayContaining(['model']));
    expect(Object.keys(child)).not.toEqual(expect.arrayContaining(['prompt']));
    expect(Object.keys(child)).not.toEqual(expect.arrayContaining(['seed']));
    expect(Object.keys(child)).not.toEqual(expect.arrayContaining(['upload']));
    expect(child.files.image.win).toBe('E:\\out\\Photo 1_2048.png');
    const sidecar = String(must(files.disk.get('E:\\out\\Photo 1_2048.json')).text);
    expect(FrameSidecarSchema.parse(JSON.parse(sidecar))).toMatchObject({
      origin: 'imported',
      parentId: frame.id,
    });
    expect(must(engine.calls.posts[0]).input.name).toBe(`${frame.imageSha256}.jpg`);
  });

  it('cuts out into an RGBA child of the same size and answers a repeat from the cache by its key', async () => {
    const { submit, settle, frame, frames, jobs } = withSource();

    await submit({ frameId: frame.id, kind: 'cutout' });
    await settle();
    const child = frames.rows.at(-1);
    expect(child).toMatchObject({
      origin: 'imported',
      mode: 'cutout',
      transparent: true,
      width: 512,
    });
    expect(child?.key).toBe(
      postProcessKey({
        kind: 'cutout',
        version: 1,
        engineLock: 'lock.fake',
        sourceSha256: frame.imageSha256,
      }),
    );

    const again = await submit({ frameId: frame.id, kind: 'cutout' });
    await settle();

    expect(again.cached).toEqual([{ jobId: again.jobIds[0], frameId: child?.id }]);
    expect(jobs.records.at(-1)?.job.state).toBe('cached');
    expect(frames.rows.filter((row) => row.mode === 'cutout')).toHaveLength(1);
  });

  it('refuses 2048 for a long side of 2048 or more, as for any frame', async () => {
    const { submit, frame, turns } = withSource({}, { width: 3000, height: 2000 });

    expect((await rejection(submit({ frameId: frame.id, kind: 'upscale-2048' }))).code).toBe(
      'INVALID_INPUT',
    );
    expect(turns.rows).toEqual([]);
  });

  it('is INTERNAL when the registry has no model to run it on, and stores nothing', async () => {
    const { submit, frame, turns, jobs } = withSource({ noModels: true });

    expect((await rejection(submit({ frameId: frame.id, kind: 'cutout' }))).code).toBe('INTERNAL');
    expect(turns.rows).toEqual([]);
    expect(jobs.records).toEqual([]);
  });

  it('makes the child of a child imported too, named from the child', async () => {
    const { submit, settle, frame, frames } = withSource();
    await submit({ frameId: frame.id, kind: 'cutout' });
    await settle();
    const cutout = frames.rows.at(-1);

    await submit({ frameId: cutout?.id ?? 'frm_none', kind: 'upscale-2048' });
    await settle();

    expect(frames.rows.at(-1)).toMatchObject({
      origin: 'imported',
      mode: 'upscale-2048',
      parentId: cutout?.id,
    });
    expect(frames.rows.at(-1)?.files.image.win).toBe('E:\\out\\Photo 1_cutout_2048.png');
  });
});
