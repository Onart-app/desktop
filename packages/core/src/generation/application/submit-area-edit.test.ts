import { AREA_MIN } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { areaTextsOf } from '../../prompts/index.ts';
import { PROJECT, REQUEST, setupGeneration } from '../../testing/generation-world.ts';

import type { AreaChannel, GenerationRequest } from '@onart/contracts';
import type { ReadMaskChannel } from './detail-areas.ts';

const INIT = 'ast_0000000041';
const MASK = 'ast_0000000042';

/** A reader of a 4 × 4 mask whose painted channels each hold one area. */
const reader =
  (painted: readonly AreaChannel[]): ReadMaskChannel =>
  (_ref, channel) => {
    const values = new Uint8Array(16);
    if (painted.includes(channel)) {
      values.fill(AREA_MIN, 5, 7);
    }
    return Promise.resolve({ width: 4, height: 4, values });
  };

/** A world with a picture and a mask whose painted channels are `painted`, and an area edit of them with no prompt. */
const world = (painted: readonly AreaChannel[]) => {
  const made = setupGeneration({ readMaskChannel: reader(painted) });
  for (const id of [INIT, MASK] as const) {
    made.assets.insert({
      id,
      projectId: PROJECT.id,
      sha256: (id === INIT ? 'a' : 'b').repeat(64),
      name: 'area.png',
      format: 'png',
      width: 640,
      height: 480,
      path: { win: `E:\\out\\_refs\\${id}.png`, wsl: `/mnt/e/out/_refs/${id}.png` },
      createdAt: '2026-10-16T11:00:00.000Z',
    });
  }
  const request: GenerationRequest = {
    ...REQUEST,
    mode: 'inpaint',
    prompt: '',
    init: INIT,
    mask: MASK,
    seeds: [5],
  };
  return { ...made, request };
};

describe('generate.submit of detail areas with references', () => {
  it('keeps the request’s references in the job that redraws every area', async () => {
    const { submit, jobs, assets, request } = world(['green']);
    const REF = 'ast_0000000043';
    assets.insert({
      id: REF,
      projectId: PROJECT.id,
      sha256: 'c'.repeat(64),
      name: 'face.png',
      format: 'png',
      width: 640,
      height: 480,
      path: { win: `E:\\out\\_refs\\${REF}.png`, wsl: `/mnt/e/out/_refs/${REF}.png` },
      createdAt: '2026-10-16T11:00:00.000Z',
    });

    await submit({ ...request, prompt: 'a face', detail: {}, refs: [REF] });

    const [job] = jobs.records;
    expect(job?.resolved.detail?.boxes).toHaveLength(1);
    expect(job?.resolved.refs.map((ref) => ref.ref)).toEqual([REF]);
  });
});

describe('generate.submit of an area edit with no prompt', () => {
  it('runs the fix default for a mask of red areas only', async () => {
    const { submit, jobs, request } = world(['red']);

    await submit(request);

    expect(jobs.records[0]?.resolved).toMatchObject({ prompt: areaTextsOf().edit });
    expect(jobs.records[0]?.resolved.remove).toBeUndefined();
  });

  it('runs the remove default for a mask of blue areas only', async () => {
    const { submit, jobs, request } = world(['blue']);

    await submit(request);

    expect(jobs.records[0]?.resolved.remove).toEqual({
      prompt: areaTextsOf().remove,
      fix: false,
    });
  });

  it('details a mask of green areas only with no detail asked: no whole-frame strength, no empty edit pass', async () => {
    const { submit, jobs, request } = world(['green']);

    await submit(request);

    const { resolved } = jobs.records[0] ?? {};
    expect(resolved?.detail).toMatchObject({ alone: true });
    expect(resolved?.strength).toBeUndefined();
  });

  it('refuses a mask that paints no area before anything is stored', async () => {
    const { submit, jobs, request } = world([]);

    await expect(submit(request)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { reason: 'empty-mask' },
    });
    expect(jobs.records).toHaveLength(0);
  });

  it('still refuses a request with no prompt and no mask', async () => {
    const { submit, request } = world(['red']);

    await expect(submit({ ...request, mask: undefined })).rejects.toMatchObject({
      code: 'UNSUPPORTED_BY_MODEL',
      details: { reason: 'prompt-missing' },
    });
  });
});
