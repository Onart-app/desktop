import { describe, expect, it } from 'vitest';

import { toPickFrame } from './pick-frame.ts';

import type { Frame } from '@onart/contracts';

const frame = {
  id: 'frm_0000000001',
  turnId: 'trn_0000000001',
  status: 'trashed',
  files: {
    image: { win: 'E:\\out\\_trash\\fur\\fur_qwen21_sketch_s7_v2.png', wsl: '/mnt/e/out/x.png' },
    sidecar: { win: 'E:\\out\\x.json', wsl: '/mnt/e/out/x.json' },
  },
} as unknown as Frame;

describe('toPickFrame', () => {
  it('names the frame by its file, leaves an absent vote absent and reads an absent comment as null', () => {
    expect(toPickFrame(frame)).toEqual({
      id: 'frm_0000000001',
      name: 'fur_qwen21_sketch_s7_v2',
      turnId: 'trn_0000000001',
      status: 'trashed',
      comment: null,
      path: frame.files.image,
    });
  });

  it('carries the vote and the comment', () => {
    expect(toPickFrame({ ...frame, vote: 'dislike', comment: 'ok' })).toMatchObject({
      vote: 'dislike',
      comment: 'ok',
    });
  });
});
