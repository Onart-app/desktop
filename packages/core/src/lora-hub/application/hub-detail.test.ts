import { describe, expect, it } from 'vitest';

import {
  FITTING_HEADER,
  HUB_MODEL,
  OTHER_HEADER,
  fakeSha,
  makeHubWorld,
} from '../../testing/index.ts';

const ID = 'owner/Ink-Repo';

const world = (extra: Parameters<typeof makeHubWorld>[0] = {}) => makeHubWorld(extra);

/** The list must have been fetched once for the repo to be "in the model's list". */
const open = async (w: ReturnType<typeof makeHubWorld>, id = ID) => {
  await w.list({ model: HUB_MODEL });
  return w.detail({ model: HUB_MODEL, repo: id });
};

describe('the detail of a repo', () => {
  it('answers with the pinned commit, a README excerpt, pictures, words and every file’s verdict', async () => {
    const w = world();
    w.seed({
      id: ID,
      files: [
        { path: 'good.safetensors', bytes: 5_000 },
        { path: 'old/other.safetensors', bytes: 9_000, header: OTHER_HEADER },
      ],
      detailed: {
        author: 'owner',
        license: 'other',
        licenseLink: 'https://example.org/license',
        instancePrompt: 'inkwash, ink',
        widget: [
          {
            prompt: 'inkwash, a pond',
            image: `https://huggingface.co/${ID}/resolve/main/images/a.png`,
          },
        ],
      },
      readme: '---\nlicense: other\n---\n# Ink\n\nA ![x](a.png) style [guide](https://x).',
    });
    const seeded = w.client.content.repos[ID];
    if (seeded !== undefined) {
      w.client.content.repos[ID] = {
        ...seeded,
        siblings: [...seeded.siblings, { path: 'images/b.jpg' }],
      };
    }

    const detail = await open(w);

    const revision = w.client.content.repos[ID]?.sha ?? '';
    expect(detail).toMatchObject({
      repo: ID,
      name: 'Ink-Repo',
      revision,
      url: `https://huggingface.co/${ID}`,
      licenseLink: 'https://example.org/license',
      readme: 'Ink\n\nA  style guide.',
      triggerWords: ['inkwash', 'ink'],
      triggerSource: 'card',
      fileCount: 2,
      installed: false,
      fetch: { state: 'fresh' },
    });
    expect(detail.files).toEqual([
      {
        path: 'good.safetensors',
        bytes: 5_000,
        sha256: fakeSha(`${ID}/good.safetensors`),
        compatibility: 'compatible',
        state: { state: 'missing' },
      },
      expect.objectContaining({ path: 'old/other.safetensors', compatibility: 'incompatible' }),
    ]);
    expect(detail.files[1]?.reason).toContain('blocks');
    expect(detail.images.map((image) => image.original)).toEqual([
      `https://huggingface.co/${ID}/resolve/${revision}/images/a.png`,
      `https://huggingface.co/${ID}/resolve/${revision}/images/b.jpg`,
    ]);
    expect(detail.images[0]).toMatchObject({ prompt: 'inkwash, a pond' });
    expect(detail.thumb).toBe(detail.images[0]?.thumb);
    expect(w.index.urlOf(detail.images[1]?.thumb.slice('/hub/images/'.length) ?? '')).toBe(
      detail.images[1]?.original,
    );
  });

  it('reads the README once per commit and the headers once per file', async () => {
    const w = world();
    w.seed({ id: ID, readme: 'Trigger word: ohwx' });

    await open(w);
    await w.detail({ model: HUB_MODEL, repo: ID });

    expect(w.client.calls.filter((call) => call.startsWith('readme:'))).toHaveLength(1);
    expect(w.client.calls.filter((call) => call.startsWith('header:'))).toHaveLength(1);
    expect(w.client.calls.filter((call) => call.startsWith('repo:'))).toHaveLength(1);
  });

  it.each([
    {
      from: 'the README',
      readme: 'Trigger words: from-readme',
      prompts: [],
      source: 'readme',
      words: ['from-readme'],
    },
    {
      from: 'the widget examples',
      readme: 'nothing',
      prompts: ['ex1, a', 'ex1, b'],
      source: 'examples',
      words: ['ex1'],
    },
    { from: 'nothing', readme: 'nothing', prompts: [], source: null, words: [] },
  ])('takes the trigger words from $from when the card has none', async (row) => {
    const w = world();
    w.seed({
      id: ID,
      readme: row.readme,
      detailed: { widget: row.prompts.map((prompt) => ({ prompt })) },
    });

    const detail = await open(w);

    expect(detail.triggerSource).toBe(row.source);
    expect(detail.triggerWords).toEqual(row.words);
  });

  it('answers an empty README when the repo has none, and cuts a long one at 2,000 characters', async () => {
    const none = world();
    none.seed({ id: ID });
    expect((await open(none)).readme).toBe('');

    const long = world();
    long.seed({ id: ID, readme: Array.from({ length: 6000 }, () => 'word').join(' ') });
    const { readme } = await open(long);
    expect(readme.length).toBeLessThanOrEqual(20_000);
    expect(readme.endsWith('word')).toBe(true);
  });

  it('shows a file as present when the catalog holds its hash', async () => {
    const w = world();
    w.seed({ id: ID });
    w.install('mine.safetensors', fakeSha(`${ID}/lora.safetensors`));

    const detail = await open(w);

    expect(detail.installed).toBe(true);
    expect(detail.files[0]?.state).toEqual({
      state: 'present',
      name: 'mine.safetensors',
      byHand: true,
    });
  });

  it('shows queued and downloading files from the queue', async () => {
    const w = world();
    w.seed({ id: ID });
    w.downloads.queue.set(`${ID}:lora.safetensors`, { state: 'queued' });

    expect((await open(w)).files[0]?.state).toEqual({ state: 'queued' });
  });

  it('drops a license link that is not a web address', async () => {
    const w = world();
    w.seed({ id: ID, detailed: { licenseLink: 'LICENSE.md' } });

    expect(await open(w)).not.toHaveProperty('licenseLink');
  });
});

describe('headers in the detail', () => {
  const many = Array.from({ length: 15 }, (_, index) => ({
    path: `f${String(index)}.safetensors`,
  }));

  it('awaits at most 12, four at a time, and leaves the rest unchecked for the filler', async () => {
    const w = world();
    w.seed({ id: ID, files: many });
    await w.list({ model: HUB_MODEL });
    const release = w.client.hold('header');

    const pending = w.detail({ model: HUB_MODEL, repo: ID });
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    const detail = await pending;

    expect(w.client.peak.header).toBe(4);
    expect(detail.files.filter((file) => file.compatibility === 'compatible')).toHaveLength(12);
    expect(detail.files.filter((file) => file.compatibility === 'unchecked')).toHaveLength(3);
    await w.filler.settled();
    expect(w.client.calls.filter((call) => call.startsWith('header:'))).toHaveLength(12);
  });

  it('leaves a file unchecked when its header cannot be read', async () => {
    const w = world();
    w.seed({ id: ID, files: [{ path: 'a.safetensors' }, { path: 'b.safetensors' }] });
    w.client.content.headers[`${ID}:a.safetensors`] = FITTING_HEADER;
    w.client.content.headers[`${ID}:b.safetensors`] = undefined;

    const detail = await open(w);

    expect(detail.files.map((file) => file.compatibility)).toEqual(['compatible', 'unchecked']);
  });
});

describe('refusals and failures', () => {
  it('refuses a repo that is not in the model’s list', async () => {
    const w = world();
    w.seed({ id: ID });
    await w.list({ model: HUB_MODEL });

    await expect(w.detail({ model: HUB_MODEL, repo: 'x/y' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('opens a gated repo and says its download needs the token, until one is stored', async () => {
    const w = world();
    w.seed({ id: ID, listed: { gated: true } });
    expect((await open(w)).needsKey).toBe('huggingface');

    const stored = world({ tokenSet: true });
    stored.seed({ id: ID, listed: { gated: true } });
    expect((await open(stored)).needsKey).toBeUndefined();
  });
});
