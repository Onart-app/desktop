import { afterEach, describe, expect, it } from 'vitest';

import { runModels } from './mcp/tools/models.ts';
import { testTool } from './mcp/testing/tool-context.ts';
import {
  fakeStudio,
  gen,
  genShort,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

/** A catalog row of a Hugging Face repo, as the studio answers it. */
const repoRow = (repo: string, hub: Record<string, unknown>, unbuilt?: string) => ({
  id: `hf-${repo.replace('/', '-')}-0123abcd`,
  label: repo.split('/')[1],
  maker: repo.split('/')[0],
  modes: [],
  license: { name: 'other', commercial: 'unknown' },
  bytes: 0,
  missingBytes: 0,
  fit: 'unknown',
  installed: 'none',
  source: 'hub',
  provider: 'huggingface',
  rank: 70_000,
  card: repo,
  ...(unbuilt === undefined ? {} : { unbuilt }),
  hub: { repo, runnable: 0, verified: false, likes: 1, downloads: 2, ...hub },
});

const PAGE = {
  gpu: { totalMb: 24_576 },
  ramMb: 65_536,
  templates: { version: '0.1.0' },
  fetch: { state: 'fresh' },
  items: [
    repoRow('acme/sdxl-finetune', { state: 'runs', family: 'sdxl' }),
    repoRow('acme/te', { state: 'refused', refusal: 'part' }, 'a part of a model'),
  ],
  total: 1,
  next: null,
  hidden: 0,
};

describe('onart models --catalog --provider huggingface', () => {
  it('lists Hugging Face’s image models, shortens each row to its repo, state, family and reason, and says what cannot run', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/models/catalog': () => PAGE }));

    const short = await genShort(['models', '--catalog', '--provider', 'huggingface'], {
      ONART_URL: url,
    });

    expect(short.exitCode).toBe(0);
    expect(inputsOf('/rpc/models/catalog')[0]).toMatchObject({
      filters: { provider: ['huggingface'] },
    });
    expect(short.json).toMatchObject({
      models: [
        { repo: 'acme/sdxl-finetune', state: 'runs', family: 'sdxl', provider: 'huggingface' },
        { repo: 'acme/te', state: 'refused', why: expect.any(String) as unknown },
      ],
    });
    expect(short.stderr).toMatch(/1 Hugging Face repo\(s\).*unbuilt/);
  });

  it('keeps the repo of a row whose file was installed (the model’s own row, no hub block) and reads it as installed', async () => {
    const installed = {
      ...repoRow('acme/sdxl-finetune', {}),
      hub: undefined,
      installed: 'complete',
    };
    const url = await fakeStudio(
      studioRoutes({ '/rpc/models/catalog': () => ({ ...PAGE, items: [installed] }) }),
    );

    const short = await genShort(['models', '--catalog', '--provider', 'huggingface'], {
      ONART_URL: url,
    });

    expect(short.json).toMatchObject({
      models: [{ repo: 'acme/sdxl-finetune', state: 'installed', installed: 'complete' }],
    });
  });

  it('takes --search as a wide search of Hugging Face with that provider, and as --narrow with any other', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/models/catalog': () => PAGE }));

    await gen(['models', '--catalog', '--provider', 'huggingface', '--search', 'illustrious'], {
      ONART_URL: url,
    });
    await gen(['models', '--catalog', '--search', 'flux'], { ONART_URL: url });
    const short = await gen(
      ['models', '--catalog', '--provider', 'huggingface', '--search', 'ab'],
      {
        ONART_URL: url,
      },
    );

    const [wide, narrow] = inputsOf('/rpc/models/catalog');
    expect(wide).toMatchObject({ search: 'illustrious', filters: { provider: ['huggingface'] } });
    expect(wide).toMatchObject({ narrow: '' });
    expect(narrow).toMatchObject({ narrow: 'flux' });
    expect(narrow).not.toHaveProperty('search');
    // a search of two letters is refused before any call
    expect(short.exitCode).toBe(1);
    expect(inputsOf('/rpc/models/catalog')).toHaveLength(2);
  });

  it('is the MCP catalog action with the provider: the repos come back as rows with their hub block', async () => {
    const { tool } = testTool(
      await fakeStudio(studioRoutes({ '/rpc/models/catalog': () => PAGE })),
    );

    const outcome = await runModels({ action: 'catalog', provider: 'huggingface' }, tool);

    expect(outcome).toMatchObject({
      result: {
        items: [
          { hub: { repo: 'acme/sdxl-finetune', state: 'runs' } },
          { unbuilt: expect.any(String) as unknown },
        ],
      },
    });
    expect(inputsOf('/rpc/models/catalog')[0]).toMatchObject({
      filters: { provider: ['huggingface'] },
    });
  });
});
