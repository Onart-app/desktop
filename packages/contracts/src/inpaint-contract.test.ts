import { describe, expect, it } from 'vitest';

import { checkAdapter } from './adapter-contract.ts';
import { qwenImage21Manifest } from './fixtures/qwen-image-2-1.ts';
import { ManifestSchema, modeInputs } from './manifest.ts';
import { engineInputsOf, jobImages } from './resolved-job.ts';

import type { ModelAdapter } from './adapter.ts';
import type { AdapterIssue } from './adapter-contract.ts';
import type { EngineJob, ResolvedImage, ResolvedJob } from './resolved-job.ts';

// The inpaint mode's contract: the mask is a job image like the others, and `size: 'init'` is the base's own size.

const fixture = qwenImage21Manifest as { modes: Record<string, unknown> };
const manifestJson = {
  ...fixture,
  modes: {
    ...fixture.modes,
    inpaint: { init: true, mask: true, refs: { min: 0, max: 9 }, size: 'init' },
  },
};
const manifest = ManifestSchema.parse(manifestJson);

const image = (ref: ResolvedImage['ref'], digit: string): ResolvedImage => ({
  ref,
  sha256: digit.repeat(64),
  path: `E:\\in\\${digit}.png`,
  width: 640,
  height: 480,
});

const MASK = image('ast_0000000003', 'c');

const JOB: ResolvedJob = {
  jobId: 'job_0000000001',
  model: manifest.id,
  adapterVersion: '1.0.0+test',
  mode: 'inpaint',
  profile: 'standard',
  prompt: 'p',
  promptResolved: 'p',
  negative: '',
  seed: 1,
  width: 640,
  height: 480,
  steps: 10,
  cfg: 1,
  transparent: false,
  refs: [image('ast_0000000001', 'a')],
  init: image('frm_0000000002', 'b'),
  mask: MASK,
  loras: [],
};

describe('jobImages', () => {
  it('lists the refs, then the init, then the mask, and engineInputsOf stages each once', () => {
    expect(jobImages(JOB).map((one) => one.ref)).toEqual([
      'ast_0000000001',
      'frm_0000000002',
      'ast_0000000003',
    ]);
    const twice = { ...JOB, refs: [...JOB.refs, MASK] };
    expect(
      engineInputsOf(twice)
        .map((one) => one.sha256)
        .sort(),
    ).toEqual(['a', 'b', 'c'].map((d) => d.repeat(64)));
  });

  it('is the refs alone for a job with neither init nor mask', () => {
    const bare: ResolvedJob = { ...JOB };
    delete bare.init;
    delete bare.mask;
    expect(jobImages(bare)).toEqual(JOB.refs);
  });
});

describe('a mode sized by its init image', () => {
  it('reads as size init, and a manifest that gives it no init is refused', () => {
    expect(modeInputs(manifest.modes.inpaint ?? {})).toMatchObject({
      init: true,
      mask: true,
      size: 'init',
    });
    const noInit = ManifestSchema.safeParse({
      ...manifestJson,
      modes: { ...manifestJson.modes, inpaint: { size: 'init' } },
    });
    expect(noInit.error?.issues[0]?.message).toMatch(/size "init" needs an init image/);
  });

  const toy = (build: (job: ResolvedJob) => EngineJob): ModelAdapter => ({
    manifest,
    buildJob: build,
  });
  const good = (job: ResolvedJob): EngineJob => ({
    jobId: job.jobId,
    engine: manifest.engine,
    payload: {
      prompt: job.promptResolved,
      seed: job.seed,
      // the size comes from the staged base, so it follows the job only through the base
      width: job.draw?.width ?? job.init?.width ?? job.width,
      height: job.draw?.height ?? job.init?.height ?? job.height,
      loras: job.loras.map((lora) => lora.name),
      files: job.files ?? null,
    },
    inputs: engineInputsOf(job),
  });
  const outputSize = (job: EngineJob) => {
    const { width, height } = job.payload as { width: number; height: number };
    return { width, height };
  };
  const codes = (issues: AdapterIssue[]): string[] => [...new Set(issues.map((one) => one.code))];

  it('is checked with the base at the job size and a mask of the base size, and passes for an adapter that stages both', () => {
    const issues = checkAdapter(toy(good), manifestJson, { outputSize }).filter(
      (one) => one.mode === 'inpaint',
    );
    expect(
      issues.filter((one) => one.code === 'size-ignored' || one.code === 'size-wrong'),
    ).toEqual([]);
  });

  it('finds an adapter that forgets to stage the mask', () => {
    const forgetful = toy((job) => {
      const withoutMask: ResolvedJob = { ...job };
      delete withoutMask.mask;
      return { ...good(job), inputs: engineInputsOf(withoutMask) };
    });
    const issues = checkAdapter(forgetful, manifestJson, { outputSize });
    expect(codes(issues.filter((one) => one.mode === 'inpaint'))).toContain('input-missing');
  });
});
