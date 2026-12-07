import { describe, expect, it } from 'vitest';

import { makeFakeAdapter } from '../testing/index.ts';
import { makeAdapterRegistry } from './adapter-registry.ts';
import { makeFrameSize } from './frame-size.ts';

import type { ResolvedImage } from '@onart/contracts';

const PROJECT = 'prj_0000000001' as const;
const REF = 'ast_0000000002' as const;

const frameSize = makeFrameSize({
  adapters: makeAdapterRegistry([makeFakeAdapter()]),
  resolveImages: (_project, refs) =>
    refs.map((ref): ResolvedImage => ({
      ref,
      sha256: 'a'.repeat(64),
      path: 'E:\\refs\\one.png',
      width: 1000,
      height: 500,
    })),
});

describe('makeFrameSize', () => {
  it('answers the size a submit would resolve, in the mode it is given', () => {
    expect(frameSize({ model: 'fake-model', mode: 't2i', size: 1024, aspect: '16:9' })).toEqual({
      mode: 't2i',
      width: 1024,
      height: 576,
      warnings: [],
    });
    // an edit: the ref's proportion
    expect(
      frameSize({ model: 'fake-model', mode: 'edit', projectId: PROJECT, refs: [REF], size: 640 }),
    ).toEqual({
      mode: 'edit',
      width: 896,
      height: 448,
      warnings: [],
    });
    // an inpaint: the base's own size, and the base is required
    expect(
      frameSize({ model: 'fake-model', mode: 'inpaint', projectId: PROJECT, init: REF, size: 640 }),
    ).toMatchObject({ mode: 'inpaint', width: 1000, height: 500 });
    expect(() => frameSize({ model: 'fake-model', mode: 'inpaint' })).toThrow(
      expect.objectContaining({ code: 'INVALID_INPUT' }),
    );
    expect(() => frameSize({ model: 'nope', mode: 't2i' })).toThrow(
      expect.objectContaining({ code: 'NOT_FOUND' }),
    );
  });
});
