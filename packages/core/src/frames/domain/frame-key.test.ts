import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { frameKey, postProcessKey } from './frame-key.ts';

import type { ResolvedJob } from '@onart/contracts';

const HASH = 'a'.repeat(64);

const JOB: ResolvedJob = {
  jobId: 'job_0000000001',
  model: 'some-model',
  adapterVersion: '1.0.0+lock.abcd',
  mode: 't2i',
  profile: 'standard',
  prompt: 'a coin',
  promptResolved: 'a coin, resolved',
  negative: '',
  seed: 5,
  width: 512,
  height: 512,
  steps: 10,
  cfg: 1,
  sampler: 'euler',
  transparent: false,
  refs: [],
  loras: [],
};

describe('frameKey', () => {
  it('is a sha256 that does not depend on the job id, the raw prompt or the profile name', () => {
    const key = frameKey(JOB);

    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(frameKey({ ...JOB, jobId: 'job_0000000002', prompt: 'other', profile: 'x' })).toBe(key);
  });

  it('changes with every field of the job that shapes the picture', () => {
    const changes = {
      seed: { seed: 6 },
      promptResolved: { promptResolved: 'b' },
      negative: { negative: 'blurry' },
      size: { width: 520 },
      steps: { steps: 11 },
      cfg: { cfg: 2 },
      sampler: { sampler: 'dpmpp' },
      strength: { strength: 0.5 },
      transparent: { transparent: true },
      engineLock: { adapterVersion: '1.0.0+lock.ffff' },
      mode: { mode: 'edit' },
      parent: { parentId: 'frm_0000000001' },
      refHash: {
        refs: [{ ref: 'ast_0000000001', sha256: HASH, path: 'E:\\a.png', width: 1, height: 1 }],
      },
      loraHash: { loras: [{ name: 'x', sha256: HASH, strength: 1 }] },
      loraStrength: { loras: [{ name: 'x', sha256: HASH, strength: 0.5 }] },
      boxes: { boxes: [{ x: 0, y: 0, w: 1, h: 1, kind: 'object', words: 'a lamp' }] },
    } as const;

    for (const [field, change] of Object.entries(changes)) {
      expect(frameKey({ ...JOB, ...change } as ResolvedJob), field).not.toBe(frameKey(JOB));
    }
  });

  describe("the model's own knobs", () => {
    it('keeps the key of every frame made before knobs, and changes it only with a knob that was set', () => {
      // computed by the code before `params` existed: the key of a job with no knob must never move
      expect(frameKey(JOB)).toBe(
        '19116c4d94552ee8066ecfd2a31f5e444f3d511c06fad8d917ed3f2e9270e96a',
      );
      const set = frameKey({ ...JOB, params: { shift: 5 } });
      expect(set).not.toBe(frameKey(JOB));
      expect(frameKey({ ...JOB, params: { shift: 6 } })).not.toBe(set);
    });
  });

  describe('named pictures', () => {
    const picture = (digit: string) => ({
      ref: 'frm_0000000001' as const,
      sha256: digit.repeat(64),
      path: 'E:\\a.png',
      width: 1,
      height: 1,
    });

    it('keeps the key of a job with none, and changes it with a picture, its name and its content', () => {
      expect(frameKey({ ...JOB, images: {} })).toBe(frameKey(JOB));
      const control = frameKey({ ...JOB, images: { control: [picture('b')] } });
      expect(control).not.toBe(frameKey(JOB));
      expect(frameKey({ ...JOB, images: { style: [picture('b')] } })).not.toBe(control);
      expect(frameKey({ ...JOB, images: { control: [picture('c')] } })).not.toBe(control);
    });
  });

  it('tells a LoRA applied whole from the same file with its model half alone, and keeps the key of a LoRA with no encoder half', () => {
    const lora = { name: 'x', sha256: HASH, strength: 1 };
    const plain = frameKey({ ...JOB, loras: [lora] });

    expect(frameKey({ ...JOB, loras: [{ ...lora, encoder: true }] })).not.toBe(plain);
    expect(plain).toBe('8fe6f8e35e2bb0190a7a931324e70d2ce4d9b7d5b1a950da41d86bd4a2cbf772');
  });

  describe('the model files', () => {
    const FILES = {
      diffusion: { variant: 'int8_convrot', sha256: 'b'.repeat(64) },
      textEncoder: { variant: 'int8_convrot', sha256: 'c'.repeat(64) },
    };

    it('changes with the sha256 of any one role, but not with the variant id alone', () => {
      const key = frameKey({ ...JOB, files: FILES });

      expect(key).not.toBe(frameKey(JOB));
      expect(
        frameKey({
          ...JOB,
          files: { ...FILES, textEncoder: { ...FILES.textEncoder, sha256: 'd'.repeat(64) } },
        }),
      ).not.toBe(key);
      expect(
        frameKey({
          ...JOB,
          files: { ...FILES, diffusion: { ...FILES.diffusion, variant: 'renamed' } },
        }),
      ).toBe(key);
    });
  });

  it('keeps the key of a job on the cu130 lock, so frames made before an engine update still answer', () => {
    // computed from the engine's key lock as the first frames were made; a change here re-keys every stored frame
    expect(frameKey({ ...JOB, adapterVersion: '1.0.0+lock.26236627' })).toBe(
      'b51b81c02abd2ae0abc8e41836e050f04c1f1e50f8120e71951a0ae780539cea',
    );
  });

  it('ignores where a ref lies: the same bytes are the same input', () => {
    const ref = { ref: 'ast_0000000001', sha256: HASH, width: 1, height: 1 } as const;
    const a = frameKey({ ...JOB, refs: [{ ...ref, path: 'E:\\a.png' }] });
    const b = frameKey({ ...JOB, refs: [{ ...ref, ref: 'frm_0000000002', path: 'D:\\b.png' }] });

    expect(a).toBe(b);
  });
});

describe('postProcessKey', () => {
  const INPUT = { kind: 'upscale-2048', version: 1, engineLock: 'lock.abcd', sourceSha256: HASH };

  it('is stable and a sha256', () => {
    expect(postProcessKey(INPUT)).toBe(postProcessKey({ ...INPUT }));
    expect(postProcessKey(INPUT)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes with the procedure, version, engine lock and source bytes, and never equals a generation key', () => {
    const changes = [
      { kind: 'cutout' },
      { version: 2 },
      { engineLock: 'lock.ef01' },
      { sourceSha256: 'b'.repeat(64) },
      { helper: 'c'.repeat(64) },
      { helperFiles: { vae: 'd'.repeat(64) } },
      { target: { width: 1024, height: 1024 } },
      { degrid: false as const },
    ];

    for (const change of changes) {
      expect(postProcessKey({ ...INPUT, ...change }), JSON.stringify(change)).not.toBe(
        postProcessKey(INPUT),
      );
    }
    expect(postProcessKey(INPUT)).not.toBe(frameKey(JOB));
  });

  it('is byte for byte what a press has always been keyed as, for either procedure and for `upscale` of the 2048 plan', () => {
    const always = (name: string): string =>
      createHash('sha256')
        .update(`{"engineLock":"lock.abcd","postprocess":"${name}","source":"${HASH}","version":1}`)
        .digest('hex');

    expect(postProcessKey(INPUT)).toBe(always('upscale-2048'));
    expect(postProcessKey({ ...INPUT, kind: 'cutout' })).toBe(always('cutout'));
    expect(postProcessKey({ ...INPUT, kind: 'upscale' })).toBe(always('upscale-2048'));
  });
});
