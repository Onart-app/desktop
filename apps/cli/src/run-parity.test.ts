import { ModelInfoSchema, otherModelRequest } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { FRAME, PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

import type { GeneratedFrame, StoredGenerationRequest } from '@onart/contracts';

afterEach(stopFakeStudio);

const AT = '2026-10-16T10:00:00.000Z';

/** `models.list` of a studio whose default model is Qwen (core marks it). */
const MODELS = [
  ModelInfoSchema.parse({
    id: 'qwen-image-2.1',
    name: 'Qwen',
    engine: 'comfy',
    default: true,
    modes: [{ name: 't2i', label: 'T2I', inputs: { refs: null, init: false, mask: false } }],
    profiles: [
      { name: 'sketch', label: 'S', longSide: 768, steps: 15, cfg: 1, cfgWithNegative: 3 },
      {
        name: 'standard',
        label: 'M',
        longSide: 1024,
        steps: 25,
        cfg: 1,
        cfgWithNegative: 3,
        default: true,
      },
      { name: 'detail', label: 'L', longSide: 2048, steps: 40, cfg: 1, cfgWithNegative: 3 },
    ],
    aspects: ['1:1', '4:5'],
    steps: { min: 1, max: 60 },
    cfg: { min: 1, max: 8, step: 0.5 },
    samplers: ['euler', 'dpmpp_2m'],
    schedulers: ['simple'],
    limits: { minSide: 256, maxSide: 2048 },
    supports: { loras: true, negative: true, transparent: false },
  }),
];

/** The user's saved profile of Qwen: the standard area, 30 steps, another sampler and a LoRA; a stored `aspect` or `count` (a legacy row) is not read. */
const SAVED = {
  id: 'prf_0123456789',
  model: 'qwen-image-2.1',
  name: 'Portrait',
  values: {
    steps: 30,
    cfg: 1,
    cfgWithNegative: 3,
    longSide: 1024,
    aspect: '4:5',
    count: 3,
    sampler: 'dpmpp_2m',
    loras: [{ name: 'ink', strength: 0.7 }],
  },
  createdAt: AT,
};

/** A saved profile whose area no built-in profile has: its size is «Розмір», not an exact width and height. */
const BIG = {
  ...SAVED,
  id: 'prf_9876543210',
  name: 'Large',
  values: { ...SAVED.values, longSide: 1536 },
};

const sent = (): Record<string, unknown> =>
  (inputsOf('/rpc/generate/submit') as Record<string, unknown>[]).at(-1) ?? {};

const studio = (extra: Record<string, () => unknown> = {}) =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
      '/rpc/models/list': () => MODELS,
      '/rpc/profiles/list': () => [SAVED, BIG],
      ...extra,
    }),
  );

/** The request of the frame `FRAME`, as the fake studio's thread holds it. */
const GENERATED = FRAME as GeneratedFrame;

const STORED_TEXT: StoredGenerationRequest = {
  projectId: PROJECT.id,
  threadId: THREAD.id,
  model: 'qwen-image-2.1',
  mode: 't2i',
  prompt: 'a gold coin',
};

/** A studio whose `FRAME` was made by `request` and which lists `models`. */
const studioOf = (request: object, models: unknown[]) =>
  studio({
    '/rpc/models/list': () => models,
    '/rpc/frames/get': () => FRAME,
    '/rpc/threads/get': () => ({
      thread: THREAD,
      turns: [
        {
          kind: 'generate',
          id: FRAME.turnId,
          projectId: PROJECT.id,
          threadId: THREAD.id,
          author: 'agent:cli',
          createdAt: AT,
          jobIds: [],
          request,
        },
      ],
    }),
  });

describe('onart run: the user’s saved profile, a frame’s request and the studio’s default model', () => {
  it('takes --profile <saved name> as the panel would send it, options given override it', async () => {
    const url = await studio();
    const base = ['run', '--project', 'demo', '--prompt', 'a coin', '--profile', 'portrait'];

    expect((await gen(base, { ONART_URL: url })).exitCode).toBe(0);
    expect(sent()).toMatchObject({
      profile: 'standard',
      advanced: { steps: 30, sampler: 'dpmpp_2m' },
      loras: [{ name: 'ink', strength: 0.7 }],
    });
    // the stored count is not read: the request leaves the seeds to the run's own default
    expect(sent()).not.toHaveProperty('seeds');

    await gen([...base, '--steps', '12', '--seed', '9'], { ONART_URL: url });
    expect(sent()).toMatchObject({ seeds: [9], advanced: { steps: 12, sampler: 'dpmpp_2m' } });
  });

  it('sends a saved profile’s own area as `size`, never a ratio or an exact width and height', async () => {
    const url = await studio();

    await gen(['run', '--project', 'demo', '--prompt', 'a coin', '--profile', 'large'], {
      ONART_URL: url,
    });
    expect(sent()).toMatchObject({ profile: 'standard', size: 1536 });
    for (const key of ['aspect', 'width', 'height']) {
      expect(sent(), key).not.toHaveProperty(key);
    }
  });

  it('a profile of the model comes before a saved one of the same name, and a warning says so', async () => {
    const same = { ...SAVED, name: 'Standard' };
    const url = await studio({ '/rpc/profiles/list': () => [same] });

    const { json } = await gen(
      ['run', '--project', 'demo', '--prompt', 'a coin', '--profile', 'standard'],
      { ONART_URL: url },
    );

    expect(sent()).toMatchObject({ profile: 'standard' });
    expect(sent()).not.toHaveProperty('seeds');
    expect(
      (json.warnings as string[]).some((line) => line.includes('"Standard" was not used')),
    ).toBe(true);
  });

  it('--from re-runs the stored request of a frame, options given override it', async () => {
    const url = await studio({
      '/rpc/frames/get': () => FRAME,
      '/rpc/threads/get': () => ({
        thread: THREAD,
        turns: [
          {
            kind: 'generate',
            id: FRAME.turnId,
            projectId: PROJECT.id,
            threadId: THREAD.id,
            author: 'agent:cli',
            createdAt: AT,
            jobIds: [],
            request: {
              projectId: PROJECT.id,
              threadId: THREAD.id,
              model: 'qwen-image-2.1',
              mode: 't2i',
              prompt: 'a gold coin',
              negative: 'blurry',
              profile: 'detail',
              aspect: { width: 1344, height: 768 },
              seeds: { count: 4 },
              advanced: { steps: 33 },
            },
          },
        ],
      }),
    });

    await gen(['run', '--from', FRAME.id], { ONART_URL: url });
    expect(sent()).toMatchObject({
      prompt: 'a gold coin',
      negative: 'blurry',
      profile: 'detail',
      aspect: { width: 1344, height: 768 },
      advanced: { steps: 33 },
    });
    expect(sent()).not.toHaveProperty('seeds');

    await gen(['run', '--from', FRAME.id, '--seed', '7'], { ONART_URL: url });
    expect(sent()).toMatchObject({ seeds: [7] });

    await gen(
      ['run', '--from', FRAME.id, '--prompt', 'a silver coin', '--aspect', '1:1', '--count', '2'],
      {
        ONART_URL: url,
      },
    );
    expect(sent()).toMatchObject({ prompt: 'a silver coin', aspect: '1:1', seeds: { count: 2 } });
  });

  it('--from with another --model sends the request the studio’s own fit makes, and names what was not carried', async () => {
    const stored: StoredGenerationRequest = {
      ...STORED_TEXT,
      profile: 'detail',
      seeds: { count: 4 },
      advanced: { steps: 33, sampler: 'dpmpp_2m' },
      loras: [{ name: 'ink', strength: 0.8 }],
    };
    const other = ModelInfoSchema.parse({
      ...MODELS[0],
      id: 'other',
      default: undefined,
      profiles: MODELS[0]?.profiles.slice(0, 2),
      samplers: ['euler'],
      supports: { loras: false, negative: true, transparent: false },
    });
    const url = await studioOf(stored, [...MODELS, other]);
    const wanted = otherModelRequest(GENERATED, stored, other);

    const { json } = await gen(['run', '--from', FRAME.id, '--model', 'other'], { ONART_URL: url });

    expect(wanted.ok && sent()).toEqual({
      ...(wanted.ok ? wanted.request : {}),
      author: 'agent:cli',
    });
    expect(sent()).toMatchObject({ model: 'other', seeds: [GENERATED.seed], of: FRAME.id });
    expect(json.warnings).toContain('not carried to other: profile, sampler, loras');

    await gen(['run', '--from', FRAME.id, '--model', 'other', '--seed', '9'], { ONART_URL: url });
    expect(sent()).toMatchObject({ seeds: [9], of: FRAME.id });
  });

  it('--from on the same model keeps the link of a frame that repeats another (`of`)', async () => {
    const original = 'frm_bbbbbbbbbb';
    const url = await studioOf({ ...STORED_TEXT, of: original }, MODELS);

    await gen(['run', '--from', FRAME.id], { ONART_URL: url });
    expect(sent()).toMatchObject({ of: original });

    await gen(['run', '--from', FRAME.id, '--model', STORED_TEXT.model], { ONART_URL: url });
    expect(sent()).toMatchObject({ of: original });
  });

  it('--from with a model that has no mode for the stored pictures sends nothing and answers UNSUPPORTED_BY_MODEL', async () => {
    const url = await studioOf({ ...STORED_TEXT, mode: 'edit', refs: ['frm_aaaaaaaaaa'] }, [
      ...MODELS,
      ModelInfoSchema.parse({ ...MODELS[0], id: 'other' }),
    ]);

    const { exitCode, json } = await gen(['run', '--from', FRAME.id, '--model', 'other'], {
      ONART_URL: url,
    });

    expect(exitCode).toBe(1);
    expect(json).toMatchObject({
      error: { code: 'UNSUPPORTED_BY_MODEL', details: { issues: [{ code: 'refs-count' }] } },
    });
    expect(inputsOf('/rpc/generate/submit')).toEqual([]);
  });

  it('a project with no default model takes the studio’s, and `project add` says which', async () => {
    const bare = { ...PROJECT, defaultModel: undefined };
    const url = await studio({
      '/rpc/projects/list': () => [bare],
      '/rpc/projects/add': () => bare,
    });

    expect(
      (await gen(['run', '--project', 'demo', '--prompt', 'x'], { ONART_URL: url })).exitCode,
    ).toBe(0);
    expect(sent()).toMatchObject({ model: 'qwen-image-2.1' });

    const added = await gen(['project', 'add', 'demo', '--root', 'E:\\out'], { ONART_URL: url });
    expect(added.json).toMatchObject({ slug: 'demo', runModel: 'qwen-image-2.1' });
    expect(added.stderr).toContain("the studio's default");
  });
});

/** A model with two knobs of its own, and a saved profile that holds one. */
const KNOBBED = ModelInfoSchema.parse({
  ...MODELS[0],
  knobs: [
    {
      name: 'shift',
      kind: 'number',
      default: 3,
      recommended: 3,
      min: 0,
      max: 100,
      step: 0.01,
      track: [0, 10],
    },
    {
      name: 'style',
      kind: 'choice',
      default: 'regular',
      recommended: 'regular',
      options: ['regular', 'nested'],
    },
  ],
});
const WITH_SHIFT = {
  ...SAVED,
  name: 'Shift',
  values: { ...SAVED.values, params: { shift: 6, gone: 1 } },
};

describe("onart run --param: the model's own knobs", () => {
  const knobbed = (extra: Record<string, () => unknown> = {}) =>
    studio({
      '/rpc/models/list': () => [KNOBBED],
      '/rpc/profiles/list': () => [WITH_SHIFT],
      ...extra,
    });

  it('sends each as advanced.params: a number, a switch word, else a choice', async () => {
    const url = await knobbed();

    const { exitCode } = await gen(
      [
        'run',
        '--project',
        'demo',
        '--prompt',
        'a coin',
        '--param',
        'shift=5',
        '--param',
        'style=nested',
      ],
      { ONART_URL: url },
    );

    expect(exitCode).toBe(0);
    expect(sent()).toMatchObject({ advanced: { params: { shift: 5, style: 'nested' } } });
  });

  it('refuses a spec with no value before any call', async () => {
    const url = await knobbed();
    const { exitCode } = await gen(
      ['run', '--project', 'demo', '--prompt', 'a coin', '--param', 'shift'],
      {
        ONART_URL: url,
      },
    );
    expect(exitCode).not.toBe(0);
    expect(inputsOf('/rpc/generate/submit')).toEqual([]);
  });

  it("brings a saved profile's knobs, a stored request's, and lets the options given win by name", async () => {
    const url = await knobbed();
    const base = ['run', '--project', 'demo', '--prompt', 'a coin', '--profile', 'shift'];

    // a knob the model no longer takes goes along: the studio leaves it out with its warning
    await gen(base, { ONART_URL: url });
    expect(sent()).toMatchObject({ advanced: { params: { shift: 6, gone: 1 } } });

    await gen([...base, '--param', 'style=nested', '--param', 'shift=2'], { ONART_URL: url });
    expect(sent()).toMatchObject({ advanced: { params: { shift: 2, style: 'nested' } } });
  });
});

/** The saved styles of the demo project: its own first, then a global one (what `presets.list` answers for it). */
const STYLES = [
  {
    id: 'pre_0000000001',
    kind: 'style',
    name: 'Watercolor',
    text: 'soft watercolor',
    builtin: false,
    projectId: PROJECT.id,
  },
  {
    id: 'pre_0000000002',
    kind: 'style',
    name: 'Noir',
    text: 'film noir, hard light',
    builtin: false,
  },
];

describe('onart run --style', () => {
  const run = (url: string, ...more: string[]) =>
    gen(['run', '--project', 'demo', '--prompt', 'a coin', ...more], { ONART_URL: url });

  it('sends the text of the named style, asked for this project, and nothing without the option', async () => {
    const url = await studio({ '/rpc/presets/list': () => STYLES });

    expect((await run(url, '--style', ' watercolor ')).exitCode).toBe(0);
    expect(sent()).toMatchObject({ prompt: 'a coin', style: 'soft watercolor' });
    expect(inputsOf('/rpc/presets/list')).toEqual([{ kind: 'style', projectId: PROJECT.id }]);

    await run(url, '--style', 'Noir');
    expect(sent()).toMatchObject({ style: 'film noir, hard light' });
    await run(url);
    expect(sent()).not.toHaveProperty('style');
  });

  it('refuses an unknown style, naming the known ones, before anything is queued', async () => {
    const url = await studio({ '/rpc/presets/list': () => STYLES });

    const { exitCode, json } = await run(url, '--style', 'pastel');

    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect(JSON.stringify(json)).toContain('Watercolor');
    expect(inputsOf('/rpc/generate/submit')).toEqual([]);
    expect(inputsOf('/rpc/threads/ensure')).toEqual([]);
  });

  it('--from brings the stored style along, --style replaces it and --style "" drops it', async () => {
    const stored = {
      kind: 'generate',
      id: FRAME.turnId,
      projectId: PROJECT.id,
      threadId: THREAD.id,
      author: 'agent:cli',
      createdAt: AT,
      jobIds: [],
      request: {
        projectId: PROJECT.id,
        threadId: THREAD.id,
        model: 'qwen-image-2.1',
        mode: 't2i',
        prompt: 'a gold coin',
        style: 'stored paragraph',
      },
    };
    const url = await studio({
      '/rpc/presets/list': () => STYLES,
      '/rpc/frames/get': () => FRAME,
      '/rpc/threads/get': () => ({ thread: THREAD, turns: [stored] }),
    });

    await gen(['run', '--from', FRAME.id], { ONART_URL: url });
    expect(sent()).toMatchObject({ prompt: 'a gold coin', style: 'stored paragraph' });

    await gen(['run', '--from', FRAME.id, '--style', 'Noir'], { ONART_URL: url });
    expect(sent()).toMatchObject({ style: 'film noir, hard light' });

    await gen(['run', '--from', FRAME.id, '--style', ''], { ONART_URL: url });
    expect(sent()).not.toHaveProperty('style');
  });
});
