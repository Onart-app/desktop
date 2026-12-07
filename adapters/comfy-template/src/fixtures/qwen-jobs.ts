import type { ResolvedImage, ResolvedJob } from '@onart/contracts';

/** The id of the shipped entry these jobs are for. */
export const QWEN_ID = 'qwen-image-2.1';

function image(
  ref: `frm_${string}` | `ast_${string}`,
  hex: string,
  file: string,
  size: { width: number; height: number } = { width: 1000, height: 800 },
): ResolvedImage {
  return {
    ref,
    sha256: hex.repeat(64 / hex.length),
    path: `E:\\MyStudio\\data\\projects\\sandbox\\_refs\\${file}`,
    ...size,
  };
}

const REF_1 = image('frm_0000000001', 'a1', 'coat.png');
const REF_2 = image('ast_0000000002', 'b2', 'style.JPG');
/** As large as the img2img job, so the graph scales nothing. */
const INIT = image('frm_0000000003', 'c3', 'sketch.png', { width: 1024, height: 1024 });
/** A base on the 32 grid and a mask of its size: the inpaint graph samples it as it is. */
const BASE = image('frm_0000000009', '19', 'portrait.png', { width: 1024, height: 768 });
const BASE_MASK = image('ast_0000000010', '2a', 'portrait-mask.png', { width: 1024, height: 768 });

/** A t2i job at the standard profile, as core's resolver would hand it over. */
const T2I: ResolvedJob = {
  jobId: 'job_0000000001',
  model: QWEN_ID,
  adapterVersion: '1.2.0+lock.0123abcd',
  mode: 't2i',
  profile: 'standard',
  prompt: 'A yellow coin on a flat yellow background',
  promptResolved: 'A yellow coin on a flat yellow background. Ultra HD, 4K, cinematic composition.',
  negative: '',
  seed: 42,
  width: 1024,
  height: 1024,
  steps: 25,
  cfg: 1,
  sampler: 'euler',
  scheduler: 'simple',
  transparent: false,
  refs: [],
  loras: [],
};

/** One job per mode of the Qwen entry, on the shapes its golden graphs were first written for. */
export const QWEN_MODE_JOBS = {
  t2i: T2I,
  /** An edit of a 1000 × 800 first ref at the standard area, with a negative at cfg 2.5. */
  edit: {
    ...T2I,
    jobId: 'job_0000000002',
    mode: 'edit',
    prompt: 'Make the coat red',
    promptResolved: 'Make the coat red',
    negative: 'blurry, extra fingers',
    cfg: 2.5,
    width: 1152,
    height: 928,
    refs: [REF_1, REF_2],
  },
  ref: {
    ...T2I,
    jobId: 'job_0000000003',
    mode: 'ref',
    profile: 'sketch',
    prompt: 'The same coat on a mannequin',
    promptResolved: 'The same coat on a mannequin',
    width: 608,
    height: 768,
    steps: 20,
    refs: [REF_1],
  },
  img2img: { ...T2I, jobId: 'job_0000000004', mode: 'img2img', strength: 0.65, init: INIT },
  inpaint: {
    ...T2I,
    jobId: 'job_0000000013',
    mode: 'inpaint',
    prompt: 'Make the coat red',
    promptResolved: 'Make the coat red',
    width: 1024,
    height: 768,
    init: BASE,
    mask: BASE_MASK,
    parentId: 'frm_0000000009',
  },
} satisfies Record<string, ResolvedJob>;
