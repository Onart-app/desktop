import { describe, expect, it } from 'vitest';

import { findClashes } from '../../packages/core/src/template-catalog/index.ts';
import { loadKnown } from './known.ts';

const REPO = `${import.meta.dirname}/../..`;
describe('loadKnown', () => {
  it('reads the hand adapters, the entries and the post-processing list', async () => {
    const known = await loadKnown(REPO);
    const owners = new Set(known.map((one) => one.owner));
    expect(owners).toContain('qwen-image-2.1');
    expect(owners).toContain('postprocess');
    expect(owners).toContain('z-image-turbo');
    expect(known).toContainEqual(
      expect.objectContaining({ folder: 'upscale_models', name: '4x_foolhardy_Remacri.pth' }),
    );
  });

  it('leaves out the entry being re-imported', async () => {
    const owners = new Set((await loadKnown(REPO, 'z-image-turbo')).map((one) => one.owner));
    expect(owners.has('z-image-turbo')).toBe(false);
    expect(owners.has('flux1-schnell')).toBe(true);
  });
});

describe('the gate of the model folders', () => {
  it("has no unresolved collision between the entries, Qwen's manifest and the post-processing list", async () => {
    expect(findClashes(await loadKnown(REPO))).toEqual([]);
  });
});
