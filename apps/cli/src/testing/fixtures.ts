import {
  MAIN_WORKSPACE_ID,
  ModelInfoSchema,
  pathPairFromWindows,
  PROMPT_TEXT_KEYS,
} from '@onart/contracts';

import type {
  Frame,
  Job,
  Project,
  PromptTexts,
  SavedProfile,
  Thread,
  Workspace,
} from '@onart/contracts';

const AT = '2026-10-16T10:00:00.000Z';

/**
 * What `settings.prompts` answers for `profile`: every text shipped (the ones in `departures` a departure of that text), the area
 * kinds' switches as `routes` says (the shipped ones: remove and fix off, detail on).
 */
export const promptTexts = (
  profile: PromptTexts['profile'] = 'standard',
  { routes, departures }: { routes?: Partial<PromptTexts['routes']>; departures?: string[] } = {},
): PromptTexts => ({
  profile,
  texts: Object.fromEntries(
    PROMPT_TEXT_KEYS.map((key) => [
      key,
      { text: key, source: departures?.includes(key) === true ? 'departure' : 'shipped' },
    ]),
  ) as PromptTexts['texts'],
  pictures: { createPictures: true, editPictures: true },
  routes: { remove: false, edit: false, detail: true, ...routes },
  usedBy: [],
});

/** The workspace every project of the fake studio is in: «Основний», as in a migrated studio. */
export const WORKSPACE: Workspace = {
  id: MAIN_WORKSPACE_ID,
  name: 'Main',
  kind: 'normal',
  position: 0,
  createdAt: AT,
  icon: null,
  color: null,
  folder: null,
  storageRoot: null,
};

/** A project of the fake studio; its default model is the Qwen one. */
export const PROJECT: Project = {
  id: 'prj_0123456789',
  slug: 'demo',
  name: 'Demo',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: pathPairFromWindows('E:\\out'),
  defaultModel: 'qwen-image-2.1',
  createdAt: AT,
};

/** A thread of that project. */
export const THREAD: Thread = {
  id: 'thr_0123456789',
  projectId: PROJECT.id,
  slug: 'main',
  createdAt: AT,
};

/** A job of turn `trn_0123456789`, `done` unless overridden. */
export const job = (over: Partial<Job> = {}): Job => ({
  id: 'job_0123456789',
  turnId: 'trn_0123456789',
  projectId: PROJECT.id,
  threadId: THREAD.id,
  author: 'agent:cli',
  model: 'qwen-image-2.1',
  mode: 't2i',
  seed: 7,
  state: 'done',
  priority: 5,
  attempts: 1,
  createdAt: AT,
  frameId: 'frm_0123456789',
  ...over,
});

/** The frame `job()` made. */
export const FRAME: Frame = {
  origin: 'generated',
  id: 'frm_0123456789',
  key: 'a'.repeat(64),
  imageSha256: 'c'.repeat(64),
  projectId: PROJECT.id,
  threadId: THREAD.id,
  turnId: 'trn_0123456789',
  jobId: 'job_0123456789',
  author: 'agent:cli',
  model: 'qwen-image-2.1',
  adapterVersion: '1.0.0',
  engineVersion: 'comfy',
  mode: 't2i',
  profile: 'standard',
  prompt: 'a coin',
  promptResolved: 'a coin',
  negative: '',
  seed: 7,
  width: 1024,
  height: 1024,
  steps: 25,
  cfg: 1,
  transparent: false,
  refs: [],
  loras: [],
  parentId: null,
  warnings: [],
  timings: { queueMs: 5, runMs: 2000 },
  createdAt: AT,
  files: {
    image: pathPairFromWindows('E:\\out\\main\\coin_qwen21_s7.png'),
    sidecar: pathPairFromWindows('E:\\out\\main\\coin_qwen21_s7.json'),
  },
  status: 'active',
};

/** What `generate.submit` answers for one queued job. */
export const SUBMITTED = {
  turnId: 'trn_0123456789',
  jobIds: ['job_0123456789'],
  cached: [],
  warnings: ['a warning'],
};

/** One page of `models.catalog` as a studio with a 12 GB GPU answers it: one model installed, one that needs RAM too. */
export const CATALOG_PAGE = {
  gpu: { totalMb: 12_288 },
  ramMb: 65_536,
  templates: { version: '0.11.82' },
  items: [
    {
      id: 'z-image-turbo',
      label: 'Z-Image Turbo',
      maker: 'Tongyi-MAI (Alibaba)',
      params: '6B',
      modes: ['t2i'],
      license: { name: 'Apache License 2.0', commercial: 'yes' },
      thumb: '/hub/images/0123456789abcdef0123456789abcdef',
      bytes: 20_690_153_084,
      missingBytes: 0,
      fit: 'full',
      needMb: 9420,
      installed: 'complete',
      source: 'template',
      provider: 'huggingface',
      rank: 10,
      date: '2025-11-27',
      card: 'Tongyi-MAI/Z-Image-Turbo',
    },
    {
      id: 'flux1-dev',
      label: 'FLUX.1 dev',
      maker: 'Black Forest Labs',
      params: '12B',
      modes: ['t2i'],
      license: { name: 'FLUX.1 [dev] Non-Commercial License', commercial: 'no' },
      bytes: 34_000_000_000,
      missingBytes: 34_000_000_000,
      fit: 'partial',
      needMb: 24_000,
      installed: 'none',
      source: 'template',
      provider: 'huggingface',
      rank: 20,
    },
  ],
  total: 2,
  next: null,
  hidden: 0,
} as const;

/** A model with two built-in profiles, two samplers and a size grid; the studio's default. */
export const PROFILE_MODEL = ModelInfoSchema.parse({
  id: 'qwen-image-2.1',
  name: 'Qwen-Image 2.1',
  engine: 'comfy',
  default: true,
  modes: [{ name: 't2i', label: 'Text', inputs: { refs: null, init: false, mask: false } }],
  profiles: [
    { name: 'sketch', label: 'Sketch', longSide: 768, steps: 20, cfg: 1, cfgWithNegative: 2.5 },
    {
      name: 'standard',
      label: 'Regular',
      longSide: 1024,
      steps: 25,
      cfg: 1,
      cfgWithNegative: 2.5,
      default: true,
    },
  ],
  aspects: ['1:1'],
  steps: { min: 1, max: 60 },
  cfg: { min: 0, max: 6, step: 0.1 },
  samplers: ['euler', 'heun'],
  schedulers: ['simple'],
  limits: { minSide: 256, maxSide: 2048, multipleOf: 32 },
  supports: { loras: true, negative: true, transparent: false },
});

/** One of the user's saved profiles for `PROFILE_MODEL`. */
export const SAVED_PROFILE: SavedProfile = {
  id: 'prf_0000000001',
  model: PROFILE_MODEL.id,
  name: 'Banner',
  values: { steps: 30, cfg: 1, cfgWithNegative: 3, longSide: 2048 },
  createdAt: AT,
};

/** The LoRA file of the Civitai model `civitai/4242` (version 777): its path is `<version id>/<file name>`. */
export const CIVITAI_FILE = {
  path: '777/ink-wash.safetensors',
  bytes: 150_000_000,
  sha256: 'a'.repeat(64),
  compatibility: 'compatible',
  state: { state: 'missing' },
} as const;

/** One row of `loras.hubList` for Civitai's model 4242: not locked, a Civitai download is tried with no key stored. */
const CIVITAI_ROW = {
  repo: 'civitai/4242',
  author: 'inkmaker',
  name: 'Ink Wash',
  likes: 12,
  downloads: 340,
  provider: 'civitai',
  kind: 'image',
  nsfw: false,
  fileCount: 1,
  installed: false,
} as const;

/** The page of `loras.hubList` that holds {@link CIVITAI_ROW}. */
export const CIVITAI_PAGE = {
  fetch: { state: 'fresh' },
  sources: ['huggingface', 'civitai'],
  items: [CIVITAI_ROW],
  total: 1,
  next: null,
  hidden: 0,
} as const;

/** `loras.hubDetail` of {@link CIVITAI_ROW}: its one file. */
export const CIVITAI_DETAIL = {
  ...CIVITAI_ROW,
  revision: 'b'.repeat(40),
  url: 'https://civitai.com/models/4242',
  readme: '',
  document: [],
  images: [],
  triggerWords: [],
  triggerSource: null,
  files: [CIVITAI_FILE],
  fetch: { state: 'fresh' },
} as const;
