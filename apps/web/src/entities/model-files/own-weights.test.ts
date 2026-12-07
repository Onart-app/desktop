import { describe, expect, it } from 'vitest';

import { hasOwnWeights } from './own-weights.ts';

import type { ModelFileInfo, ModelTargetFiles } from '@onart/contracts';

const file = (role: string, status: ModelFileInfo['status']): ModelFileInfo => ({
  role,
  name: `${role}.safetensors`,
  folder: role,
  bytes: 1,
  status,
});
const here = { state: 'present', root: 'E:\\m', readOnly: false, path: 'p' } as const;
const target = (
  files: ModelFileInfo[],
  roles?: ModelTargetFiles['roles'],
): Pick<ModelTargetFiles, 'files' | 'roles'> => ({ files, ...(roles && { roles }) });

describe('hasOwnWeights', () => {
  it('is true for a diffusion file in a root the studio writes', () => {
    expect(hasOwnWeights([target([file('textEncoder', here), file('diffusion', here)])])).toBe(
      true,
    );
  });

  it('is false when only a shared encoder or VAE is here, or the weights lie in a read-only root or are missing', () => {
    expect(hasOwnWeights([target([file('textEncoder', here), file('vae', here)])])).toBe(false);
    expect(hasOwnWeights([target([file('diffusion', { ...here, readOnly: true })])])).toBe(false);
    expect(hasOwnWeights([target([file('diffusion', { state: 'missing' })])])).toBe(false);
  });

  it("reads the model's own catalog roles: an encoder named clip_l is no weights", () => {
    expect(hasOwnWeights([target([file('clip_l', here)])])).toBe(true); // a role of no known kind counts
    expect(hasOwnWeights([target([file('clip_l', here)], { clip_l: 'encoder' })])).toBe(false);
  });
});
