import { describe, expect, it } from 'vitest';

import { checkAdapter } from './adapter-contract.ts';
import { qwenImage21Manifest } from './fixtures/qwen-image-2-1.ts';
import { firstRefSize, ManifestSchema, modeInputs, roleVariant } from './manifest.ts';
import { drawnSize } from './resolved-job.ts';
import { variantFileName } from './manifest-sources.ts';

import type { ModelAdapter } from './adapter.ts';
import type { AdapterIssue } from './adapter-contract.ts';
import type { EngineJob, ResolvedJob } from './resolved-job.ts';

const manifest = ManifestSchema.parse(qwenImage21Manifest);

/** The size the toy payload of a firstRef mode would take from the first ref alone, whatever the job says. */
const firstRefOnly = (job: ResolvedJob): { width: number; height: number } => {
  const first = job.refs[0];
  const mode = manifest.modes[job.mode] ?? {};
  const longSide = manifest.profiles[job.profile]?.longSide ?? job.width;
  return modeInputs(mode).size === 'firstRef' && first !== undefined
    ? firstRefSize(first, job.areaSide ?? longSide)
    : drawnSize(job);
};

/** A correct toy adapter over the fixture manifest; the cases below break one rule each. */
const toyBuild = (job: ResolvedJob): EngineJob => ({
  jobId: job.jobId,
  engine: manifest.engine,
  payload: {
    prompt: job.promptResolved,
    seed: job.seed,
    ...drawnSize(job),
    loras: job.loras.map((lora) => ({ name: lora.name, strength: lora.strength })),
    files: Object.fromEntries(
      ['diffusion', 'textEncoder', 'vae'].map((role) => [
        role,
        variantFileName(roleVariant(manifest, role, job.files?.[role]?.variant)),
      ]),
    ),
  },
  inputs: [...job.refs, ...(job.init === undefined ? [] : [job.init])].map((image) => ({
    name: `${image.sha256}.png`,
    sha256: image.sha256,
    source: image.path,
  })),
});

const toy = (build: (job: ResolvedJob) => EngineJob = toyBuild): ModelAdapter => ({
  manifest,
  buildJob: build,
});

const outputSize = (job: EngineJob) => {
  const { width, height } = job.payload as { width: number; height: number };
  return { width, height };
};

const codes = (issues: AdapterIssue[]): string[] => [...new Set(issues.map((one) => one.code))];

describe('checkAdapter', () => {
  it('finds nothing wrong with a correct adapter', () => {
    expect(checkAdapter(toy(), qwenImage21Manifest, { outputSize })).toEqual([]);
  });

  it('reports a manifest that does not parse, and stops there', () => {
    const issues = checkAdapter(toy(), { ...(qwenImage21Manifest as object), modes: {} });
    expect(codes(issues)).toEqual(['manifest-invalid']);
    expect(issues[0]?.message).toMatch(/at least one mode/);
  });

  it('reports a manifest that is not the adapter’s own', () => {
    const other = { ...(qwenImage21Manifest as object), version: '9.9.9' };
    expect(codes(checkAdapter(toy(), other))).toEqual(['manifest-mismatch']);
  });

  it('reports a throw, the wrong engine and the wrong job id per mode × profile', () => {
    const thrown = checkAdapter(
      toy((job) => {
        if (job.mode === 'img2img') {
          throw new Error('no img2img');
        }
        return toyBuild(job);
      }),
      qwenImage21Manifest,
    );
    expect(codes(thrown)).toEqual(['build-threw']);
    expect(thrown.map((one) => `${one.mode ?? ''}/${one.profile ?? ''}`)).toContain(
      'img2img/sketch',
    );
    const wrong = toy((job) => ({ ...toyBuild(job), engine: 'stub', jobId: 'job_9999999999' }));
    expect(codes(checkAdapter(wrong, qwenImage21Manifest))).toEqual([
      'engine-mismatch',
      'job-id-mismatch',
    ]);
  });

  it('reports a non-deterministic or mutating build', () => {
    let calls = 0;
    const counted = toy((job) => {
      calls += 1;
      return { ...toyBuild(job), payload: { ...toyBuild(job).payload, calls } };
    });
    expect(codes(checkAdapter(counted, qwenImage21Manifest))).toContain('not-deterministic');
    const mutating = toy((job) => {
      job.loras.push({ name: 'x', sha256: 'a'.repeat(64), strength: 1 });
      return toyBuild(job);
    });
    expect(codes(checkAdapter(mutating, qwenImage21Manifest))).toContain('mutates-job');
  });

  it('reports a missing input, prompt or seed', () => {
    const noInputs = toy((job) => ({ ...toyBuild(job), inputs: [] }));
    expect(codes(checkAdapter(noInputs, qwenImage21Manifest))).toEqual(['input-missing']);
    const raw = toy((job) => toyBuild({ ...job, promptResolved: job.prompt }));
    expect(codes(checkAdapter(raw, qwenImage21Manifest))).toEqual(['prompt-missing']);
    const fixedSeed = toy((job) => toyBuild({ ...job, seed: 1 }));
    expect(codes(checkAdapter(fixedSeed, qwenImage21Manifest))).toEqual(['seed-ignored']);
  });

  it('reports a payload that does not change with the job size', () => {
    const square = toy((job) => toyBuild({ ...job, width: 512, height: 512 }));
    expect(codes(checkAdapter(square, qwenImage21Manifest))).toEqual(['size-ignored']);
  });

  it('reports an adapter that draws the frame instead of the draw box an off-grid frame asks', () => {
    const framesOnly = toy((job) => {
      const built = toyBuild(job);
      return {
        ...built,
        payload: { ...built.payload, width: job.width, height: job.height },
      };
    });
    const issues = checkAdapter(framesOnly, qwenImage21Manifest, { outputSize });
    expect(codes(issues)).toEqual(['size-wrong']);
  });

  it('reports an edit adapter that sizes from the first reference whatever the job says', () => {
    const ignoresShape = toy((job) => ({
      ...toyBuild(job),
      payload: { ...toyBuild(job).payload, ...firstRefOnly(job) },
    }));
    const issues = checkAdapter(ignoresShape, qwenImage21Manifest, { outputSize });
    expect(codes(issues)).toContain('size-wrong');
    expect(new Set(issues.map((one) => one.mode))).toEqual(new Set(['edit']));
  });

  it('tries an edit with the first reference shape, at the profile area and at the job area, and with a shape of its own', () => {
    const seen: string[] = [];
    const record = toy((job) => {
      if (job.mode === 'edit' && job.profile === 'standard' && job.refs.length === 1) {
        seen.push(`${String(job.width)}x${String(job.height)}:${String(job.areaSide)}`);
      }
      return toyBuild(job);
    });
    checkAdapter(record, qwenImage21Manifest, { outputSize });
    // the asked shape (2:3), the ref's own at 1024, and the ref's own at an `areaSide` of 512
    expect(seen).toEqual(
      expect.arrayContaining(['1024x683:undefined', '1152x928:undefined', '576x448:512']),
    );
  });

  it('reports LoRAs that never reach the payload', () => {
    const dropped = toy((job) => toyBuild({ ...job, loras: [] }));
    const issues = checkAdapter(dropped, qwenImage21Manifest);
    expect(codes(issues)).toEqual(['lora-missing']);
    expect(issues.map((one) => one.message)).toContain(
      'LoRA contract\\first-lora.safetensors is not in the payload',
    );
  });

  it('reports a variant whose file never reaches the payload, and one that changes nothing', () => {
    const ignoring = toy((job) => toyBuild({ ...job, files: undefined }));
    const issues = checkAdapter(ignoring, qwenImage21Manifest);
    expect(codes(issues)).toEqual(['variant-missing']);
    expect(issues.map((one) => one.message)).toContain(
      'diffusion variant bf16: qwen_image_2.1_bf16.safetensors is not in the payload',
    );
    expect(issues.map((one) => one.message)).toContain(
      'textEncoder variant w4a8: qwen3vl_8b_w4a8.safetensors is not in the payload',
    );
    // the vae has one variant, so there is nothing to choose and nothing to report
    expect(issues.some((one) => one.message.startsWith('vae'))).toBe(false);
  });

  it('reports a payload that names a variant but ignores a stale default (a job with no files)', () => {
    const needsFiles = toy((job) => {
      if (job.files === undefined) {
        return toyBuild({
          ...job,
          files: { diffusion: { variant: 'bf16', sha256: 'a'.repeat(64) } },
        });
      }
      return toyBuild(job);
    });
    expect(codes(checkAdapter(needsFiles, qwenImage21Manifest))).toEqual(['files-default']);
  });

  it('builds the jobs of a manifest without sources as before, with no files', () => {
    const base = structuredClone(qwenImage21Manifest) as Record<string, unknown>;
    delete base.sources;
    const stub: ModelAdapter = {
      manifest: ManifestSchema.parse(base),
      buildJob: (job) => {
        expect(job).not.toHaveProperty('files');
        return toyBuild(job);
      },
    };
    expect(checkAdapter(stub, base, { outputSize })).toEqual([]);
  });
});
