import { describe, expect, it } from 'vitest';

import { stubAdapter } from './index.ts';

import type { ResolvedImage, ResolvedJob } from '@onart/contracts';

const image = (
  ref: `frm_${string}` | `ast_${string}`,
  hex: string,
  file: string,
): ResolvedImage => ({
  ref,
  sha256: hex.repeat(32),
  path: `E:\\MyStudio\\data\\projects\\sandbox\\_refs\\${file}`,
  width: 1000,
  height: 500,
});

const PATTERN: ResolvedJob = {
  jobId: 'job_0000000001',
  model: 'stub',
  adapterVersion: '1.0.0+lock.0123abcd',
  mode: 'pattern',
  profile: 'standard',
  prompt: 'a test card',
  promptResolved: 'a test card, resolved',
  negative: 'noise',
  seed: 7,
  width: 512,
  height: 384,
  steps: 6,
  cfg: 3,
  transparent: false,
  refs: [],
  loras: [],
};

const JOBS = {
  pattern: PATTERN,
  remix: {
    ...PATTERN,
    jobId: 'job_0000000002',
    mode: 'remix',
    // what core settles for a 1000 × 500 first ref at the standard profile: its own proportion
    width: 736,
    height: 352,
    refs: [image('frm_0000000003', 'a1', 'one.PNG'), image('ast_0000000004', 'b2', 'two.jpg')],
  },
  tint: {
    ...PATTERN,
    jobId: 'job_0000000005',
    mode: 'tint',
    profile: 'sketch',
    width: 256,
    height: 256,
    steps: 3,
    strength: 0.4,
    init: image('frm_0000000006', 'c3', 'init.png'),
  },
  patch: {
    ...PATTERN,
    jobId: 'job_0000000008',
    mode: 'patch',
    // a patch keeps the base's own size, off the grid or not
    width: 1000,
    height: 500,
    init: image('frm_0000000009', 'c3', 'base.png'),
    mask: image('ast_0000000010', 'd4', 'mask.png'),
    refs: [image('ast_0000000011', 'e5', 'look.png')],
  },
  loras: {
    ...PATTERN,
    jobId: 'job_0000000007',
    loras: [
      { name: 'stub\\warm.safetensors', sha256: 'd4'.repeat(32), strength: 0.75 },
      { name: 'cool.safetensors', sha256: 'e5'.repeat(32), strength: 1.5 },
    ],
  },
} satisfies Record<string, ResolvedJob>;

describe('stubAdapter.buildJob', () => {
  it.each(Object.entries(JOBS))('builds the %s job (golden)', (_name, job) => {
    expect(stubAdapter.buildJob(job)).toMatchSnapshot();
  });

  it('renders the size core settled for a remix, whether the first reference sets it or the request does', () => {
    expect(stubAdapter.buildJob(JOBS.remix).payload).toMatchObject({
      pattern: 'mosaic',
      width: 736,
      height: 352,
    });
    const asked = { ...JOBS.remix, width: 512, height: 512 };
    expect(stubAdapter.buildJob(asked).payload).toMatchObject({ width: 512, height: 512 });
  });

  it('takes the mode default strength when the job has none', () => {
    const noStrength: ResolvedJob = { ...JOBS.tint };
    delete noStrength.strength;
    expect(stubAdapter.buildJob(noStrength).payload).toMatchObject({ init: { strength: 0.4 } });
  });

  it('stages the base, the mask and the references of a patch, and names the mask in the payload', () => {
    const built = stubAdapter.buildJob(JOBS.patch);
    expect(built.inputs).toHaveLength(3);
    expect(built.payload).toMatchObject({ pattern: 'patch', init: { strength: 1 } });
    expect((built.payload as { mask?: string }).mask).toMatch(/^d4d4.*.png$/);
  });

  it('throws on a patch without a mask', () => {
    const noMask: ResolvedJob = { ...JOBS.patch };
    delete noMask.mask;
    expect(() => stubAdapter.buildJob(noMask)).toThrow(/needs a mask/);
  });

  it('throws on a mode the manifest lacks or a tint without an init', () => {
    expect(() => stubAdapter.buildJob({ ...PATTERN, mode: 't2i' })).toThrow(/no mode t2i/);
    const noInit: ResolvedJob = { ...JOBS.tint };
    delete noInit.init;
    expect(() => stubAdapter.buildJob(noInit)).toThrow(/needs an init/);
  });
});
