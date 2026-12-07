import { describe, expect, it } from 'vitest';

import { HUB_MODEL, FITTING_HEADER, HUB_ROOT, makeHubWorld } from '../../testing/index.ts';
import { makeLoraBriefs } from './lora-briefs.ts';

const never = (): never => {
  throw new Error('missing');
};

const ID = 'owner/Ink-Repo';
const README =
  'Dark ink-wash style. Works best for portraits; describe the brush texture.\n\nLicense: apache-2.0';

type World = ReturnType<typeof makeHubWorld>;

/** A repo from the hub, downloaded the way the server does it: planned, its origin stored, the file in place. */
const download = async (
  w: World,
  options: { readme?: string; id?: string } = {},
): Promise<string> => {
  const id = options.id ?? ID;
  w.seed({
    id,
    detailed: { instancePrompt: 'inkwash' },
    ...(options.readme === undefined ? {} : { readme: options.readme }),
  });
  await w.list({ model: HUB_MODEL });
  const plan = await w.plan({ model: HUB_MODEL, repo: id, path: 'lora.safetensors' });
  if (plan.kind !== 'ready') {
    throw new Error('not ready');
  }
  w.origins.put(plan.origin);
  w.install(plan.plan.catalogName, plan.origin.sha256);
  await w.catalog.settled();
  return plan.plan.catalogName;
};

const briefsOf = (w: World) =>
  makeLoraBriefs({
    catalog: w.catalog,
    manifests: w.manifests,
    origins: w.origins,
    cache: w.cache,
  });

describe('makeLoraBriefs', () => {
  it('gives the label, the card trigger words and the notes of the kept README', async () => {
    const w = makeHubWorld();
    const name = await download(w, { readme: README });

    const briefs = await briefsOf(w)(HUB_MODEL, [{ name, strength: 1 }]);

    expect(briefs).toEqual([
      {
        label: 'Ink-Repo',
        triggerWords: ['inkwash'],
        notes: 'Dark ink-wash style. Works best for portraits; describe the brush texture.',
      },
    ]);
  });

  it("the user's own trigger words win over the card's", async () => {
    const w = makeHubWorld();
    const name = await download(w, { readme: README });
    await w.catalog.setTriggerWords(name, ['my ink']);

    const [brief] = await briefsOf(w)(HUB_MODEL, [{ name }]);

    expect(brief?.triggerWords).toEqual(['my ink']);
  });

  it('reads the hub cache README for an origin made before the card was kept', async () => {
    const w = makeHubWorld();
    const name = await download(w, { readme: README });
    // an origin as the studio stored it before the card was kept: `all()` carries no card, and `put` forgets it
    w.origins.all().forEach((origin) => {
      w.origins.put(origin);
    });
    expect(w.origins.card(w.origins.all()[0]?.sha256 ?? '')).toBeUndefined();

    const [brief] = await briefsOf(w)(HUB_MODEL, [{ name }]);

    expect(brief?.notes).toContain('Works best for portraits');
  });

  it('a downloaded file with no README keeps its trigger words and no notes', async () => {
    const w = makeHubWorld();
    const name = await download(w);

    const [brief] = await briefsOf(w)(HUB_MODEL, [{ name }]);

    expect(brief).toEqual({ label: 'Ink-Repo', triggerWords: ['inkwash'] });
  });

  it('leaves words guessed from widget examples out, so the guard never forces them', async () => {
    const w = makeHubWorld();
    const name = await download(w, { readme: README });
    const [entry] = await w.catalog.list(w.manifests(HUB_MODEL) ?? never());
    const guessed = {
      ...(entry ?? never()),
      triggerWords: ['A photo of a woman'],
      triggerSource: 'examples' as const,
    };
    const briefs = makeLoraBriefs({
      catalog: { list: () => Promise.resolve([guessed]), notes: () => Promise.resolve(undefined) },
      manifests: w.manifests,
      origins: w.origins,
      cache: w.cache,
    });

    const [brief] = await briefs(HUB_MODEL, [{ name }]);

    expect(brief?.triggerWords).toEqual([]);
    expect(brief?.notes).toContain('Works best for portraits');
  });

  describe('a file put in by hand', () => {
    const put = (w: World, name: string, metadata?: Record<string, string>) => {
      w.files.put(`${HUB_ROOT}\\loras\\${name}`, {
        header:
          metadata === undefined ? FITTING_HEADER : { __metadata__: metadata, ...FITTING_HEADER },
        content: name,
      });
    };

    it('takes the header text as the notes and the header trigger words', async () => {
      const w = makeHubWorld();
      put(w, 'hand.safetensors', {
        'modelspec.description': 'Soft watercolour wash.',
        'modelspec.usage_hint': 'Prompt it with "wash".',
        ss_tag_frequency: '{}',
        trigger_word: 'washy',
      });

      const briefs = await briefsOf(w)(HUB_MODEL, [{ name: 'hand' }]);

      expect(briefs).toEqual([
        {
          label: 'hand',
          triggerWords: ['washy'],
          notes: 'Soft watercolour wash. Prompt it with "wash".',
        },
      ]);
    });

    it('with neither triggers nor notes it is left out', async () => {
      const w = makeHubWorld();
      put(w, 'bare.safetensors');

      expect(await briefsOf(w)(HUB_MODEL, [{ name: 'bare' }])).toEqual([]);
    });
  });

  it('skips an unknown name, strength 0 and the same file twice, keeping the draft order', async () => {
    const w = makeHubWorld();
    const first = await download(w, { readme: README });
    w.advance(2 * 3_600_000); // the cached list of the first download expires
    const second = await download(w, { id: 'owner/Other', readme: 'Trigger word: other' });

    const briefs = await briefsOf(w)(HUB_MODEL, [
      { name: 'gone.safetensors' },
      { name: second },
      { name: first, strength: 0 },
      { name: first, strength: 0.7 },
      { name: first.toUpperCase() },
    ]);

    expect(briefs.map((brief) => brief.label)).toEqual(['Other', 'Ink-Repo']);
  });

  it('gives nothing for a model that is unknown or has no LoRA support', async () => {
    const w = makeHubWorld();
    const name = await download(w, { readme: README });
    const briefs = briefsOf(w);

    expect(await briefs('no-such-model', [{ name }])).toEqual([]);
    const noLoras = makeLoraBriefs({
      catalog: w.catalog,
      manifests: () => ({ ...w.adapter.manifest, loras: undefined }),
      origins: w.origins,
      cache: w.cache,
    });
    expect(await noLoras(HUB_MODEL, [{ name }])).toEqual([]);
  });
});
