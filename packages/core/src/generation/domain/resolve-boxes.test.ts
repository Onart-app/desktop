import { describe, expect, it } from 'vitest';

import { makeFakeAdapter } from '../../testing/index.ts';
import { layoutCaption } from './layout-caption.ts';
import { resolveRequest } from './resolve-request.ts';

import type { GenerationRequest, LayoutBox } from '@onart/contracts';

const { manifest } = makeFakeAdapter();
const BOX: LayoutBox = { x: 0.1, y: 0.1, w: 0.5, h: 0.5, kind: 'object', words: 'a lamp' };
const REF = {
  ref: 'ast_0000000002',
  sha256: 'a'.repeat(64),
  path: 'E:\\refs\\one.png',
  width: 1000,
  height: 500,
} as const;

/** The job of an edit (a mode of the fake model that takes up to three boxes) with these boxes. */
const resolve = (boxes: GenerationRequest['boxes'], mode = 'edit') =>
  resolveRequest({
    request: {
      projectId: 'prj_0000000001',
      threadId: 'thr_0000000001',
      model: 'fake-model',
      mode,
      prompt: 'a yellow coin',
      ...(mode === 'edit' ? { refs: [REF.ref] } : {}),
      ...(boxes === undefined ? {} : { boxes }),
    },
    manifest,
    adapterVersion: '2.0.0+lock.test',
    images: { refs: mode === 'edit' ? [REF] : [] },
    loras: [],
  }).job(7, 'job_0000000001');

describe('resolveRequest with layout boxes', () => {
  it('gives the model the layout caption, keeps the boxes on the job, and leaves a job without them as it was', () => {
    const job = resolve([BOX]);

    expect(job.boxes).toEqual([BOX]);
    expect(job.prompt).toBe('a yellow coin');
    expect(job.promptResolved).toBe(
      layoutCaption('a yellow coin', [BOX], { width: job.width, height: job.height }),
    );
    expect(resolve(undefined)).not.toHaveProperty('boxes');
    expect(resolve(undefined).promptResolved).toBe('a yellow coin');
  });

  it.each([
    ['takes none', [BOX], 't2i', 'boxes-not-taken'],
    ['takes fewer', [BOX, BOX, BOX, BOX], 'edit', 'boxes-too-many'],
  ])('refuses boxes to a mode that %s, naming the model', (_case, boxes, mode, reason) => {
    expect(() => resolve(boxes, mode)).toThrow(
      expect.objectContaining({
        code: 'INVALID_INPUT',
        message: expect.stringContaining('Fake model') as unknown,
        details: expect.objectContaining({ reason }) as unknown,
      }) as Error,
    );
  });
});
