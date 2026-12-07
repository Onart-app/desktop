import { describe, expect, it } from 'vitest';

import { FrameSidecarSchema, parseFrameSidecar, SIDECAR_VERSION } from './frame.ts';
import { pathPairFromWindows } from './paths.ts';

const AT = '2026-10-16T08:30:00.123Z';
const HASH = 'a'.repeat(64);

const SIDECAR = {
  sidecarVersion: SIDECAR_VERSION,
  origin: 'generated',
  id: 'frm_0123456789',
  key: HASH,
  imageSha256: 'c'.repeat(64),
  projectId: 'prj_0123456789',
  threadId: 'thr_0123456789',
  turnId: 'trn_0123456789',
  jobId: 'job_0123456789',
  author: 'agent:fern',
  model: 'qwen-image-2.1',
  adapterVersion: '1.0.0',
  engineVersion: 'comfy-0.40.0+3541246a',
  mode: 'edit',
  profile: 'standard',
  prompt: 'шуба',
  promptResolved: 'шуба',
  negative: '',
  seed: 201,
  width: 1024,
  height: 1280,
  steps: 25,
  cfg: 1,
  sampler: 'euler',
  scheduler: 'simple',
  transparent: false,
  refs: [HASH],
  loras: [{ name: 'qwen21/darkbrush.safetensors', sha256: 'b'.repeat(64), strength: 0.8 }],
  parentId: null,
  warnings: [],
  timings: { queueMs: 10, runMs: 21000 },
  createdAt: AT,
  files: {
    image: pathPairFromWindows('E:\\out\\red-scarf\\red-scarf_qwen21_s201.png'),
    sidecar: pathPairFromWindows('E:\\out\\red-scarf\\red-scarf_qwen21_s201.json'),
  },
};

/** The object without these keys. */
const without = (value: object, ...keys: string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

const IMPORTED = {
  sidecarVersion: SIDECAR_VERSION,
  origin: 'imported',
  id: 'frm_0123456780',
  key: 'd'.repeat(64),
  imageSha256: 'd'.repeat(64),
  projectId: 'prj_0123456789',
  threadId: 'thr_0123456789',
  turnId: 'trn_0123456780',
  author: 'user',
  mode: 'import',
  width: 1920,
  height: 1080,
  transparent: false,
  parentId: null,
  warnings: [],
  createdAt: AT,
  files: {
    image: pathPairFromWindows('E:\\out\\photo.jpg'),
    sidecar: pathPairFromWindows('E:\\out\\photo.json'),
  },
  upload: { name: 'Photo 1.JPG', format: 'jpeg', bytes: 2_400_000 },
};

describe('FrameSidecarSchema', () => {
  it('records the model files by role and parses a sidecar made before variants without them', () => {
    const modelFiles = {
      diffusion: { variant: 'int4_convrot', sha256: 'd'.repeat(64) },
      vae: { variant: 'bf16', sha256: 'e'.repeat(64) },
    };
    const parsed = FrameSidecarSchema.parse({ ...SIDECAR, modelFiles });
    expect(parsed).toEqual({ ...SIDECAR, modelFiles });
    expect(parsed).toMatchObject({ files: SIDECAR.files });
    expect(FrameSidecarSchema.parse(SIDECAR)).not.toHaveProperty('modelFiles');
    expect(
      FrameSidecarSchema.safeParse({ ...SIDECAR, modelFiles: { vae: { variant: 'bf16' } } })
        .success,
    ).toBe(false);
  });

  it('reads a sidecar written before the origin field (no origin) as generated', () => {
    const old = without(SIDECAR, 'origin');
    const parsed = FrameSidecarSchema.parse(old);
    expect(parsed).toEqual(SIDECAR);
    expect(parsed.origin).toBe('generated');
  });

  it('does not let an imported sidecar carry generation fields, nor a generated one miss them', () => {
    expect(FrameSidecarSchema.parse({ ...IMPORTED, prompt: 'x', seed: 4 })).not.toHaveProperty(
      'prompt',
    );
    const noPrompt = without(SIDECAR, 'prompt');
    expect(FrameSidecarSchema.safeParse(noPrompt).success).toBe(false);
    const oldNoSeed = without(SIDECAR, 'origin', 'seed');
    expect(FrameSidecarSchema.safeParse(oldNoSeed).success).toBe(false);
  });

  it("reads a sidecar of the old user author as the user's, and an agent's as it was", () => {
    expect(parseFrameSidecar({ ...IMPORTED, author: 'lead' })).toEqual(IMPORTED);
    expect(parseFrameSidecar({ ...SIDECAR, author: 'agent:fern' })).toEqual(SIDECAR);
    expect(() => parseFrameSidecar({ ...IMPORTED, author: 'someone' })).toThrow();
    expect(FrameSidecarSchema.safeParse({ ...IMPORTED, author: 'lead' }).success).toBe(false);
  });

  it('reads an old sidecar that carries a creativity, and drops the field', () => {
    expect(FrameSidecarSchema.parse({ ...SIDECAR, creativity: 50 })).toEqual(SIDECAR);
  });

  it('drops unknown keys, so a newer writer does not break reindex', () => {
    expect(FrameSidecarSchema.parse({ ...SIDECAR, extra: 1 })).toEqual(SIDECAR);
  });

  it.each([
    ['another sidecar version', { ...SIDECAR, sidecarVersion: 2 }],
    ['a LoRA without its hash', { ...SIDECAR, loras: [{ name: 'x', strength: 1 }] }],
    ['a short key', { ...SIDECAR, key: 'abc' }],
  ])('rejects %s', (_name, input) => {
    expect(FrameSidecarSchema.safeParse(input).success).toBe(false);
  });
});
