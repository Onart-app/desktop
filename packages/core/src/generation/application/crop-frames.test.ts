import { CROP_REDRAW_STRENGTH } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeCropCanvas, makeUploadAsset } from '../../frames/index.ts';
import { REQUEST, setupGeneration } from '../../testing/generation-world.ts';
import { fakeImageBytes } from '../../frames/testing/index.ts';
import {
  makeFakeAdapter,
  makeFakeRemoteAdapter,
  makeFixedClock,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeAdapterRegistry } from './adapter-registry.ts';
import { makeCropFrames } from './crop-frames.ts';

import type { Frame, FramesCropInput, FramesCropResult } from '@onart/contracts';

/** A world with one generated 512 × 512 frame whose picture can be read, and `frames.crop` over it; `cut` records the plain cuts. */
const cropWorld = async (own: 'fake-model' | 'fake-remote' = 'fake-model') => {
  const world = setupGeneration();
  await world.submit({ ...REQUEST, seeds: [5] });
  await world.settle();
  const [row] = world.frames.rows;
  if (row === undefined) {
    throw new Error('no frame was made');
  }
  const source: Frame = { ...row, model: own } as Frame;
  world.frames.update(source);
  const picture = fakeImageBytes({ width: source.width, height: source.height, salt: 'source' });
  const bytes = { read: () => Promise.resolve(picture) };
  const cuts: FramesCropInput[] = [];
  const crop = makeCropFrames({
    frames: world.frames,
    adapters: makeAdapterRegistry([makeFakeAdapter(), makeFakeRemoteAdapter()]),
    jobs: world.jobs,
    check: () => Promise.resolve(),
    cut: (input) => {
      cuts.push(input);
      return Promise.resolve(source);
    },
    canvas: makeCropCanvas({
      frames: world.frames,
      files: world.files,
      bytes,
      projects: world.projects,
      workspaces: { findById: () => undefined },
      uploadAsset: makeUploadAsset({
        assets: world.assets,
        files: world.files,
        projects: world.projects,
        ids: makeSequentialIds(),
        clock: makeFixedClock('2026-10-16T12:00:00.000Z'),
      }),
      lock: (work) => work(),
    }),
    submit: world.submit,
  });
  return { ...world, source, cuts, crop };
};

/** The resolved parameters of the job `frames.crop` queued. */
const resolvedOf = (
  jobs: Pick<ReturnType<typeof setupGeneration>['jobs'], 'findRecord'>,
  made: FramesCropResult,
) => {
  if (made.kind !== 'job') {
    throw new Error('a job was expected');
  }
  return jobs.findRecord(made.jobId)?.resolved;
};

describe('frames.crop that a model draws', () => {
  it('queues one area edit over the padded canvas with a mask of its size, the source its parent, and leaves the source as it was', async () => {
    const w = await cropWorld();
    const rect = { left: -66, top: -38, width: 900, height: 1100 };

    const made = await w.crop({ id: w.source.id, rect });

    expect(made).toMatchObject({ kind: 'job', size: { width: 900, height: 1100 }, scaled: true });
    const resolved = resolvedOf(w.jobs, made);
    expect(resolved).toMatchObject({
      mode: 'inpaint',
      width: 900,
      height: 1100,
      parentId: w.source.id,
      prompt: 'a yellow coin',
    });
    expect(resolved?.init?.width).toBe(900);
    expect(resolved?.mask).toMatchObject({ width: 900, height: 1100 });
    expect(resolved?.cardId).toBeUndefined();
    expect(w.turns.rows.at(-1)).toMatchObject({ request: { derivedFrom: w.source.id } });
    expect(w.frames.findById(w.source.id)).toEqual(w.source);
    expect(w.cuts).toHaveLength(0);

    await w.settle();
    expect(w.frames.rows.at(-1)).toMatchObject({ parentId: w.source.id, width: 900, height: 1100 });
  });

  it('redraws a picture scaled past its pixels as an image-to-image of the scaled picture, and resamples at or below them', async () => {
    const w = await cropWorld();
    const whole = { left: 0, top: 0, width: 1024, height: 1024 };

    const redrawn = await w.crop({ id: w.source.id, rect: whole, scale: 2, redraw: true });
    const resampled = await w.crop({
      id: w.source.id,
      rect: { left: 0, top: 0, width: 256, height: 256 },
      scale: 0.5,
      redraw: true,
    });

    expect(redrawn).toMatchObject({ kind: 'job', size: { width: 1024, height: 1024 } });
    expect(resolvedOf(w.jobs, redrawn)).toMatchObject({
      mode: 'img2img',
      strength: CROP_REDRAW_STRENGTH,
      parentId: w.source.id,
    });
    expect(resampled.kind).toBe('frame');
    expect(w.cuts).toHaveLength(1);
  });

  it('refuses a margin when no model has a mask mode, storing no asset and queueing no job', async () => {
    const w = await cropWorld('fake-remote');
    const assets = w.assets.rows.length;
    const jobs = w.jobs.list({}).length;

    await expect(
      w.crop({ id: w.source.id, rect: { left: -64, top: 0, width: 640, height: 512 } }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT', details: { reason: 'no-area-mode' } });

    expect(w.assets.rows).toHaveLength(assets);
    expect(w.jobs.list({})).toHaveLength(jobs);
  });

  it('refuses a request that derives from a frame in the trash', async () => {
    const w = await cropWorld();
    w.frames.update({ ...w.source, status: 'trashed' });

    await expect(w.submit({ ...REQUEST, derivedFrom: w.source.id })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { reason: 'derived-from' },
    });
  });
});
