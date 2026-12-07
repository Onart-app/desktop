import { AppError, ModelSourceSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { fakeSha, hubError, makeLlmHubWorld } from '../../testing/index.ts';

const GB = 1_000_000_000;
const QWEN = 'unsloth/Qwen3.5-4B-GGUF';
const DIR = 'hf/unsloth/Qwen3.5-4B-GGUF';

type World = ReturnType<typeof makeLlmHubWorld>;

const seedQwen = (
  world: World,
  files = [
    { path: 'M-Q6_K.gguf', bytes: 3.5 * GB },
    { path: 'mmproj-F16.gguf', bytes: 0.7 * GB },
    { path: 'mmproj-BF16.gguf', bytes: 0.8 * GB },
  ],
) => {
  world.seed({ id: QWEN, files });
};

const shaOf = (path: string): string => fakeSha(`${QWEN}/${path}`);

describe('planning a download', () => {
  it('queues the quant and then the studio’s projector, pinned to the commit, under llm/hf/<owner>/<repo>', async () => {
    const world = makeLlmHubWorld();
    seedQwen(world);
    await world.list({});
    const plan = await world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' });

    if (plan.kind !== 'ready') throw new Error(plan.kind);
    const revision = world.client.content.repos[QWEN]?.sha ?? '';
    expect(plan.root).toBe('C:\\Models');
    expect(plan.files.map((one) => [one.path, one.role, one.state.state])).toEqual([
      ['M-Q6_K.gguf', 'model', 'queued'],
      ['mmproj-F16.gguf', 'projector', 'queued'],
    ]);
    expect(plan.downloads.map((one) => one.source)).toEqual([
      {
        url: `https://huggingface.co/${QWEN}/resolve/${revision}/M-Q6_K.gguf`,
        bytes: 3.5 * GB,
        sha256: shaOf('M-Q6_K.gguf'),
        folder: 'llm/hf/unsloth/Qwen3.5-4B-GGUF',
      },
      {
        url: `https://huggingface.co/${QWEN}/resolve/${revision}/mmproj-F16.gguf`,
        bytes: 0.7 * GB,
        sha256: shaOf('mmproj-F16.gguf'),
        folder: 'llm/hf/unsloth/Qwen3.5-4B-GGUF',
      },
    ]);
    plan.downloads.forEach((one) => {
      expect(ModelSourceSchema.safeParse(one.source).success).toBe(true);
    });
    expect(plan.downloads.map((one) => one.origin)).toEqual([
      {
        sha256: shaOf('M-Q6_K.gguf'),
        repo: QWEN,
        revision,
        path: 'M-Q6_K.gguf',
        role: 'model',
        quant: 'Q6_K',
        pairSha256: shaOf('mmproj-F16.gguf'),
      },
      {
        sha256: shaOf('mmproj-F16.gguf'),
        repo: QWEN,
        revision,
        path: 'mmproj-F16.gguf',
        role: 'projector',
        quant: '',
      },
    ]);
  });

  it('queues only the quant of a repo with no projector, and takes the first writable root', async () => {
    const world = makeLlmHubWorld({
      roots: [
        { path: 'C:\\Comfy\\models', readOnly: true },
        { path: 'E:\\Models', readOnly: false },
      ],
    });
    seedQwen(world, [{ path: 'M-Q6_K.gguf', bytes: 3.5 * GB }]);
    await world.list({});
    const plan = await world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' });
    if (plan.kind !== 'ready') throw new Error(plan.kind);
    expect(plan.root).toBe('E:\\Models');
    expect(plan.downloads).toHaveLength(1);
    expect(plan.downloads[0]?.origin).not.toHaveProperty('pairSha256');
  });

  it('keeps the folders of the repo', async () => {
    const world = makeLlmHubWorld();
    seedQwen(world, [{ path: 'Q6_K/M-Q6_K.gguf', bytes: 3.5 * GB }]);
    await world.list({});
    const plan = await world.plan({ repo: QWEN, path: 'Q6_K/M-Q6_K.gguf' });
    if (plan.kind !== 'ready') throw new Error(plan.kind);
    expect(plan.downloads[0]?.source.folder).toBe('llm/hf/unsloth/Qwen3.5-4B-GGUF/Q6_K');
  });

  describe('the projector', () => {
    it.each([
      [
        'is on this PC by its hash',
        { id: `${DIR}/elsewhere.gguf`, bytes: 0.7 * GB, sha256: shaOf('mmproj-F16.gguf') },
      ],
      [
        'has a file of the folder already',
        { id: `${DIR}/mmproj-other.gguf`, bytes: 5, projector: true as const },
      ],
    ])('is not queued again when it %s', async (_name, installed) => {
      const world = makeLlmHubWorld({ installed: [installed] });
      seedQwen(world);
      await world.list({});
      const plan = await world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' });
      if (plan.kind !== 'ready') throw new Error(plan.kind);
      expect(plan.downloads.map((one) => one.file.role)).toEqual(['model']);
    });

    it('names an installed projector as the model’s pair', async () => {
      const world = makeLlmHubWorld({
        installed: [
          { id: `${DIR}/elsewhere.gguf`, bytes: 0.7 * GB, sha256: shaOf('mmproj-F16.gguf') },
        ],
      });
      seedQwen(world);
      await world.list({});
      const plan = await world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' });
      if (plan.kind !== 'ready') throw new Error(plan.kind);
      expect(plan.downloads[0]?.origin.pairSha256).toBe(shaOf('mmproj-F16.gguf'));
    });

    it('is not queued twice when it is in the queue already', async () => {
      const world = makeLlmHubWorld();
      seedQwen(world);
      await world.list({});
      world.downloads.queue.set(`${QWEN}:mmproj-F16.gguf`, { state: 'queued' });
      const plan = await world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' });
      if (plan.kind !== 'ready') throw new Error(plan.kind);
      expect(plan.downloads.map((one) => one.file.role)).toEqual(['model']);
    });
  });

  it('answers present for a quant on this PC, by its hash or by its planned id at the same size', async () => {
    const world = makeLlmHubWorld({
      installed: [{ id: 'mine/renamed.gguf', bytes: 3.5 * GB, sha256: shaOf('M-Q6_K.gguf') }],
    });
    seedQwen(world);
    await world.list({});
    expect(await world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' })).toMatchObject({
      kind: 'present',
      files: [{ path: 'M-Q6_K.gguf', state: { state: 'present', name: 'mine/renamed.gguf' } }],
    });

    world.installed.files = [{ id: `${DIR}/M-Q6_K.gguf`, bytes: 3.5 * GB }];
    expect((await world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' })).kind).toBe('present');
  });

  it('answers active for a quant in the queue', async () => {
    const world = makeLlmHubWorld();
    seedQwen(world);
    await world.list({});
    world.downloads.queue.set(`${QWEN}:M-Q6_K.gguf`, {
      state: 'downloading',
      received: 1,
      total: 2,
      percent: 50,
    });
    expect(await world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' })).toMatchObject({
      kind: 'active',
      files: [{ state: { state: 'downloading', percent: 50 } }],
    });
  });

  it.each([
    ['a known other hash', { bytes: 3.5 * GB, sha256: fakeSha('another') }],
    ['an unknown hash and another size', { bytes: 3 * GB }],
  ])('refuses a path held by another revision (%s)', async (_name, held) => {
    const world = makeLlmHubWorld({ installed: [{ id: `${DIR}/M-Q6_K.gguf`, ...held }] });
    seedQwen(world);
    await world.list({});
    await expect(world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'outdated', installed: `${DIR}/M-Q6_K.gguf` },
    });
  });

  describe('a quant split in parts', () => {
    // a short repo id: the fake's hash keeps the first 32 characters of repo and path, so the parts differ in it
    const SPLIT = 'a/b';
    const SPLIT_DIR = 'hf/a/b';
    const P1 = 'M-Q6_K-00001-of-00002.gguf';
    const P2 = 'M-Q6_K-00002-of-00002.gguf';
    const parts = [
      { path: P1, bytes: 2 * GB },
      { path: P2, bytes: 1.5 * GB },
    ];

    it('fetches every part as one model: the first part answers for it, and pairs the projector', async () => {
      const world = makeLlmHubWorld();
      world.seed({
        id: SPLIT,
        files: [...parts, { path: 'mmproj-F16.gguf', bytes: 0.7 * GB }],
        via: 'search:abl',
      });
      await world.list({ search: 'abl' });
      // a retry names a later part: it is the same model
      const plan = await world.plan({ repo: SPLIT, path: P2 });

      if (plan.kind !== 'ready') throw new Error(plan.kind);
      expect(plan.files.map((one) => [one.path, one.bytes])).toEqual([
        [P1, 3.5 * GB],
        ['mmproj-F16.gguf', 0.7 * GB],
      ]);
      expect(plan.downloads.map((one) => [one.origin.path, one.origin.role])).toEqual([
        [P1, 'model'],
        [P2, 'model'],
        ['mmproj-F16.gguf', 'projector'],
      ]);
      expect(plan.downloads.map((one) => 'pairSha256' in one.origin)).toEqual([true, false, false]);
    });

    it('counts as present only when every part is whole, and fetches only the parts that are missing', async () => {
      const world = makeLlmHubWorld({
        installed: [{ id: `${SPLIT_DIR}/${P1}`, bytes: 2 * GB, sha256: fakeSha(`${SPLIT}/${P1}`) }],
      });
      world.seed({ id: SPLIT, files: parts, via: 'search:abl' });
      await world.list({ search: 'abl' });

      const half = await world.plan({ repo: SPLIT, path: P1 });
      if (half.kind !== 'ready') throw new Error(half.kind);
      expect(half.downloads.map((one) => one.origin.path)).toEqual([P2]);

      world.installed.files = [
        ...world.installed.files,
        { id: `${SPLIT_DIR}/${P2}`, bytes: 1.5 * GB, sha256: fakeSha(`${SPLIT}/${P2}`) },
      ];
      expect(await world.plan({ repo: SPLIT, path: P1 })).toMatchObject({
        kind: 'present',
        files: [{ path: P1, state: { name: `${SPLIT_DIR}/${P1}` } }],
      });
    });
  });

  describe('a newer revision of an installed file', () => {
    const OLD = { id: `${DIR}/M-Q6_K.gguf`, bytes: 3.5 * GB, sha256: fakeSha('another') };

    it('is fetched to take the old one’s place when the swap says the old one may go', async () => {
      const checked: string[] = [];
      const world = makeLlmHubWorld({
        installed: [OLD],
        swap: {
          check: (name) => {
            checked.push(name);
            return Promise.resolve();
          },
          hold: () => Promise.reject(new Error('nothing is moved while planning')),
        },
      });
      seedQwen(world, [{ path: 'M-Q6_K.gguf', bytes: 3.5 * GB }]);
      await world.list({});

      const plan = await world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' });

      if (plan.kind !== 'ready') throw new Error(plan.kind);
      expect(plan.downloads.map((one) => one.replaces)).toEqual([OLD.id]);
      expect(checked).toEqual([OLD.id]);
    });

    it('is refused as outdated when the old file is not provably the studio’s, and as the swap says otherwise', async () => {
      const refuse = (reason: string) => ({
        check: () => Promise.reject(new AppError('CONFLICT', 'no', { details: { reason } })),
        hold: () => Promise.reject(new Error('never')),
      });
      for (const [reason, expected] of [
        ['outdated', 'outdated'],
        ['active-llm', 'active-llm'],
      ] as const) {
        const world = makeLlmHubWorld({ installed: [OLD], swap: refuse(reason) });
        seedQwen(world, [{ path: 'M-Q6_K.gguf', bytes: 3.5 * GB }]);
        await world.list({});
        await expect(world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' })).rejects.toMatchObject({
          code: 'CONFLICT',
          details: { reason: expected },
        });
      }
    });
  });

  it('fetches a projector by itself, and says present or active for one that is here or in the queue', async () => {
    const world = makeLlmHubWorld();
    world.seed({
      id: QWEN,
      files: [{ path: 'M-Q6_K.gguf' }, { path: 'mmproj-F16.gguf' }, { path: 'mmproj-Q8_0.gguf' }],
    });
    await world.list({});
    const plan = await world.plan({ repo: QWEN, path: 'mmproj-Q8_0.gguf' });
    expect(plan).toMatchObject({
      kind: 'ready',
      files: [{ path: 'mmproj-Q8_0.gguf', role: 'projector', state: { state: 'queued' } }],
      downloads: [{ origin: { role: 'projector', path: 'mmproj-Q8_0.gguf' } }],
    });
    expect(plan.kind === 'ready' ? plan.downloads : []).toHaveLength(1);
  });

  it('refuses what is not a downloadable quant', async () => {
    const world = makeLlmHubWorld();
    world.seed({
      id: QWEN,
      files: [
        { path: 'M-Q4_K_M-00001-of-00002.gguf' },
        { path: 'mmproj-F16.gguf' },
        { path: 'mtp-Q4_K_M.gguf' },
        { path: 'bad dir/M-Q6_K.gguf' },
      ],
    });
    await world.list({});
    await expect(
      world.plan({ repo: QWEN, path: 'M-Q4_K_M-00001-of-00002.gguf' }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'split' },
    });
    for (const path of ['mtp-Q4_K_M.gguf', 'nothing.gguf']) {
      await expect(world.plan({ repo: QWEN, path })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    await expect(world.plan({ repo: QWEN, path: 'bad dir/M-Q6_K.gguf' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'path' },
    });
  });

  it('refuses a gated repo while no token is stored, naming Hugging Face as the source', async () => {
    const world = makeLlmHubWorld();
    world.seed({ id: QWEN, listed: { gated: true }, files: [{ path: 'M-Q6_K.gguf', bytes: GB }] });
    await world.list({});
    await expect(world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'gated', source: 'huggingface' },
    });
  });

  it('refuses when no model root is writable', async () => {
    const world = makeLlmHubWorld({ roots: [{ path: 'C:\\Comfy', readOnly: true }] });
    seedQwen(world);
    await world.list({});
    await expect(world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'no-model-root' },
    });
  });

  it('refuses a repo nothing listed, and a repo Hugging Face cannot be asked about', async () => {
    const world = makeLlmHubWorld();
    seedQwen(world);
    await expect(world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await world.list({});
    world.cache.repos.clear();
    world.client.fail(hubError('offline'));
    await expect(world.plan({ repo: QWEN, path: 'M-Q6_K.gguf' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'offline' },
    });
  });

  it('plans a repo a wide search showed', async () => {
    const world = makeLlmHubWorld();
    world.seed({ id: 'stranger/abl-GGUF', files: [{ path: 'M-Q4_K_M.gguf' }], via: 'search:abl' });
    await world.list({ search: 'abl' });
    expect((await world.plan({ repo: 'stranger/abl-GGUF', path: 'M-Q4_K_M.gguf' })).kind).toBe(
      'ready',
    );
  });
});
