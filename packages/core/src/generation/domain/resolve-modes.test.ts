import { describe, expect, it } from 'vitest';

import { makeFakeAdapter } from '../../testing/index.ts';
import { resolveRequest } from './resolve-request.ts';

import type { GenerationRequest, Manifest, ResolvedImage } from '@onart/contracts';

const { manifest } = makeFakeAdapter();

const REQUEST: GenerationRequest = {
  projectId: 'prj_0000000001',
  threadId: 'thr_0000000001',
  model: 'fake-model',
  mode: 'edit',
  prompt: 'a yellow coin',
};

const ref = (id: ResolvedImage['ref']): ResolvedImage => ({
  ref: id,
  sha256: 'a'.repeat(64),
  path: 'refs/one.png',
  width: 1000,
  height: 500,
});

/** The job of an edit request against `named` with one reference. */
const edit = (named: Manifest, request: Partial<GenerationRequest>) =>
  resolveRequest({
    request: { ...REQUEST, ...request },
    manifest: named,
    adapterVersion: '2.0.0+lock.test',
    images: { refs: [ref('frm_0000000009')] },
    loras: [],
  });

describe('a mode is read by what it takes', () => {
  it('settles a model whose modes carry other names exactly as the conventional ones', () => {
    const renamed: Manifest = {
      ...manifest,
      modes: Object.fromEntries(
        Object.entries(manifest.modes).map(([name, mode]) => [`${name}-renamed`, mode]),
      ),
    };
    const asks = { refs: ['frm_0000000009' as const], size: 704 };

    const other = edit(renamed, { ...asks, mode: 'edit-renamed' }).job(7, 'job_0000000001');

    expect({ ...other, mode: 'edit' }).toEqual(edit(manifest, asks).job(7, 'job_0000000001'));
    expect(other.parentId).toBe('frm_0000000009');
  });

  it('snaps an edit to its mode grid (the limits grid when it states none) and warns when the area is capped', () => {
    const asks = { refs: ['frm_0000000009' as const], size: 700 };
    const withEdit = (fields: object): Manifest => ({
      ...manifest,
      modes: { ...manifest.modes, edit: { ...manifest.modes.edit, ...fields } },
    });
    const job = (named: Manifest) => edit(named, asks).job(7, 'job_0000000001');

    expect(job(withEdit({ grid: 32 }))).toMatchObject({ width: 992, height: 512, areaSide: 704 });
    expect(job(withEdit({ grid: undefined }))).toMatchObject({ areaSide: 704 });
    expect(edit(withEdit({ grid: 32, areaMax: 512 }), asks).warnings).toEqual([
      expect.stringContaining('capped to 512'),
    ]);
  });
});
