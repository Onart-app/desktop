import { FrameSchema, ModelInfoSchema } from '@onart/contracts';

import type { FrameId, GeneratedFrame, ImportedFrame, ModelInfo } from '@onart/contracts';

/**
 * A frame as the API returns it, built through the contract's schema: a 1024 × 1536 stub-free
 * Qwen frame with a prompt and a negative. `over` replaces fields; the file name follows `id`.
 */
export function frameFixture(id: FrameId, over: Record<string, unknown> = {}): GeneratedFrame {
  return FrameSchema.parse({
    id,
    key: 'a'.repeat(64),
    imageSha256: 'b'.repeat(64),
    projectId: 'prj_0000000001',
    threadId: 'thr_0000000001',
    turnId: 'trn_0000000001',
    jobId: 'job_0000000001',
    author: 'user',
    model: 'qwen-image-2.1',
    adapterVersion: '1.0.0',
    engineVersion: '1',
    mode: 't2i',
    profile: 'standard',
    prompt: 'a fox in snow',
    promptResolved: 'a fox in snow',
    negative: 'blurry',
    seed: 4242,
    width: 1024,
    height: 1536,
    steps: 25,
    cfg: 2.5,
    transparent: false,
    refs: [],
    loras: [],
    parentId: null,
    warnings: [],
    timings: { queueMs: 1, runMs: 2 },
    createdAt: '2026-10-17T11:20:00.000Z',
    files: {
      image: { win: `E:\\out\\fox_${id}.png`, wsl: `/mnt/e/out/fox_${id}.png` },
      sidecar: { win: `E:\\out\\fox_${id}.json`, wsl: `/mnt/e/out/fox_${id}.json` },
    },
    status: 'active',
    ...over,
  }) as GeneratedFrame;
}

/**
 * A picture the user uploaded, as the API returns it: no model, prompt or seed, a stored `photo.jpg`, the
 * `upload` mark (2.4 MB) and a landscape size. `over` replaces fields; the file name follows `id`.
 */
export function importedFixture(id: FrameId, over: Record<string, unknown> = {}): ImportedFrame {
  return FrameSchema.parse({
    id,
    origin: 'imported',
    key: 'd'.repeat(64),
    imageSha256: 'd'.repeat(64),
    projectId: 'prj_0000000001',
    threadId: 'thr_0000000001',
    turnId: 'trn_0000000002',
    author: 'user',
    mode: 'import',
    width: 1920,
    height: 1080,
    transparent: false,
    parentId: null,
    warnings: [],
    createdAt: '2026-10-18T14:20:00.000Z',
    files: {
      image: { win: `E:\\out\\photo_${id}.jpg`, wsl: `/mnt/e/out/photo_${id}.jpg` },
      sidecar: { win: `E:\\out\\photo_${id}.json`, wsl: `/mnt/e/out/photo_${id}.json` },
    },
    upload: { name: 'Photo 1.jpg', format: 'jpeg', bytes: 2_516_582 },
    status: 'active',
    ...over,
  }) as ImportedFrame;
}

/** `models.list` entry of the Qwen model with the given profiles and a text-to-image and an image-to-image mode (and, with `maskMode`, the mode that repaints an area of the base). */
export function modelInfoFixture(
  profiles: readonly string[] = ['sketch', 'standard', 'detail'],
  maskMode = false,
): ModelInfo {
  return ModelInfoSchema.parse({
    id: 'qwen-image-2.1',
    name: 'Qwen-Image 2.1',
    engine: 'comfy',
    modes: [
      { name: 't2i', label: 'Text to image', inputs: { refs: null, init: false, mask: false } },
      { name: 'img2img', label: 'Image to image', inputs: { refs: null, init: true, mask: false } },
      ...(maskMode
        ? [
            {
              name: 'inpaint',
              label: 'Inpaint',
              inputs: { refs: { min: 0, max: 9 }, init: true, mask: true, size: 'init' },
            },
          ]
        : []),
    ],
    profiles: profiles.map((name) => ({
      name,
      label: name === 'standard' ? 'Стандарт' : name,
      longSide: 1024,
      steps: 25,
      cfg: 1,
      cfgWithNegative: 2.5,
    })),
    aspects: ['1:1'],
    steps: { min: 1, max: 60 },
    cfg: { min: 1, max: 6, step: 0.5 },
    samplers: [],
    schedulers: [],
    supports: { loras: true, negative: true, transparent: true },
  });
}
