import { describe, expect, it } from 'vitest';

import { f, setLanguage, w } from '../../shared/i18n/index.ts';
import { KEY_WORDS } from '../../shared/lib/index.ts';
import { llmFile, llmModel, llmRepo } from '../../testing/llm-catalog.ts';
import { afloatWords } from './file-state.ts';
import { llmCard as cardOf, llmRowView as rowViewOf, modelCard } from './row-view.ts';

import type { FitReading } from '../../shared/lib/index.ts';
import type { LlmHubRepo } from '@onart/contracts';

const ctx = { failures: {}, phone: false };
/** The PC the judgement was made for: a 12GB card and 64GB of RAM. */
const PC = { gpuTotalMb: 12_288, ramMb: 65_536 };
const llmRowView = (repo: LlmHubRepo) => rowViewOf(repo, PC);
const llmCard = (repo: LlmHubRepo, slot: Parameters<typeof cardOf>[1]) => cardOf(repo, slot, PC);
/** A figure as the eye reads it: the no-break spaces of `Intl` and of the sizes are plain. */
const plain = (text: string | null | undefined): string | null | undefined =>
  text?.replaceAll(' ', ' ');

describe('the marks of a repo', () => {
  it('name one status icon: the engine first, then a model that cannot chat, then the fit; a fit not known says none', () => {
    const icons = (over: Parameters<typeof llmRepo>[1]) =>
      llmRowView(llmRepo('x/z', { curated: undefined, ...over })).marks.map((mark) => mark.icon);
    expect(icons({ needsNewerEngine: true, notAssistant: 'speech' })).toEqual(['engine-update']);
    expect(icons({ notAssistant: 'speech' })).toEqual(['no-chat']);
    expect(icons({ fit: 'partial' })).toEqual(['fit']);
    expect(icons({ fit: 'unknown' })).toEqual([]);
    expect(llmRowView(llmRepo('x/z', { notAssistant: 'speech' })).marks[0]?.label).toBe(
      w().web.entities.llm.hub.noChat(w().web.entities.llm.hub.notAssistant.speech),
    );
  });
});

describe('llmRowView', () => {
  it('gives a fit mark the card of the recommended quant’s need against the answer’s reading, and the words without one', () => {
    const repo = llmRepo('x/card', {
      fit: 'partial',
      recommended: llmFile('card-Q8_0.gguf', { recommended: true, fit: 'partial', needMb: 14_000 }),
    });
    const mark = (reading: FitReading) =>
      rowViewOf(repo, reading).marks.find((one) => one.icon === 'fit');
    expect(mark(PC)?.fit?.bars.map((bar) => [bar.kind, bar.need])).toEqual([
      ['vram', 12_288 - 1536],
      ['ram', 14_000 - (12_288 - 1536)],
    ]);
    expect(mark({ gpuTotalMb: null, ramMb: null })?.fit).toBeUndefined();
  });

  it('puts the size label, the author, the context, the licence, the release date, the quants and vision in their columns', () => {
    const facts = llmRowView(llmRepo('unsloth/y')).facts;
    expect(facts.map((fact) => [fact.slot, fact.icon, plain(fact.text)])).toEqual([
      [1, 'params', '4B'],
      [2, 'author-verified', 'unsloth'],
      [3, 'context', '256k'],
      [4, 'license', w().web.shared.lib.catalogQuery.licenses.yes],
      [5, 'released', expect.stringContaining('2026')],
      [6, 'stacks', '2'],
      [7, 'preview', w().web.entities.llm.hub.vision],
    ]);
    const bare = llmRowView(
      llmRepo('a/b', {
        params: undefined,
        contextMax: undefined,
        createdAt: undefined,
        license: undefined,
        quantCount: 1,
        vision: undefined,
      }),
    );
    expect(bare.facts.map((fact) => fact.slot)).toEqual([2]);
  });

  it('puts the compact likes and downloads on the first line', () => {
    const { stats } = llmRowView(llmRepo('x/y'));
    expect([stats.likes, plain(stats.downloads)]).toEqual(['120', plain(f().compact(4100))]);
    expect(llmRowView(llmRepo('x/y', { likes: 0, downloads: 0 })).stats).toMatchObject({
      likes: null,
      downloads: null,
    });
  });

  it('keeps the file format out of the list name', () => {
    const repo = llmRepo('unsloth/Qwen3.5-4B-GGUF', { name: 'Qwen3.5-4B-GGUF' });
    expect(llmCard(repo, ctx).name).toBe('Qwen3.5-4B');
  });

  it('is remembered by the repo object, so a refetch that kept a row keeps its words', () => {
    const repo = llmRepo('x/y');
    expect(llmRowView(repo)).toBe(llmRowView(repo));
    expect(llmRowView({ ...repo })).not.toBe(llmRowView(repo));
  });
});

describe('llmCard', () => {
  it('acts on the recommended quant, says its size and names it in the button’s tooltip', () => {
    const repo = llmRepo('x/y', { recommended: llmFile('y-Q6_K.gguf', { recommended: true }) });
    expect(llmCard(repo, ctx)).toMatchObject({
      id: 'x/y',
      title: 'x/y',
      file: 'y-Q6_K.gguf',
      action: 'download',
      word: null,
    });
    expect(llmCard(repo, ctx).label).toContain(repo.recommended?.label ?? '');
  });

  it('locks the download of a gated repo while no token is stored, and leaves an ordinary button once it is', () => {
    const gated = llmRepo('x/y', {
      recommended: llmFile('y-Q6_K.gguf', { recommended: true }),
      needsKey: 'huggingface',
      keyLocked: true,
    });
    expect(llmCard(gated, ctx)).toMatchObject({
      locked: true,
      refused: KEY_WORDS.huggingface.lock,
    });
    expect(
      llmCard({ ...gated, needsKey: undefined, keyLocked: undefined }, ctx).locked,
    ).toBeUndefined();
  });

  it('says nothing of the helper: a downloaded repo is the white check, a queued one its word', () => {
    const repo = llmRepo('x/y', {
      installed: true,
      recommended: llmFile('y-Q6_K.gguf', {
        recommended: true,
        state: { state: 'present', name: 'hf-y' },
      }),
    });
    expect(llmCard(repo, ctx)).toMatchObject({ word: null, action: 'installed' });
    const running = llmRepo('x/y', {
      recommended: llmFile('y-Q6_K.gguf', { recommended: true, state: { state: 'queued' } }),
    });
    expect(llmCard(running, ctx).word).toBe(w().web.shared.lib.hubSlot.queued);
  });
});

describe('the cards of what the hub does not list', () => {
  it('draws a `local` row of the studio as the model’s own card, once, with no download', () => {
    const model = llmModel();
    const row = llmRepo('local/Qwen.gguf', {
      author: 'local',
      provider: 'local',
      installed: true,
      local: model,
    });
    expect(llmCard(row, ctx)).toMatchObject({
      id: model.id,
      provider: 'local',
      action: 'installed',
      file: undefined,
      running: false,
      here: [],
    });
  });

  it('words a file placed by hand by its quant and context, with the white check and a menu', () => {
    const card = modelCard(llmModel());
    expect(card).toMatchObject({ id: llmModel().id, action: 'installed', menu: true, word: null });
    // the architecture and the context the header gives, then the quant and vision, as icon and word
    expect(card.facts.map((fact) => [fact.icon, fact.text])).toEqual([
      ['architecture', 'qwen35'],
      ['context', '256k'],
      ['words', 'Q6_K'],
      ['preview', w().web.entities.llm.hub.vision],
    ]);
  });
});

describe('a row while another quant of its repo is on the download chain', () => {
  const download = (state: 'queued' | 'downloading', percent: number, path = 'big.gguf') =>
    ({
      catalog: 'llm',
      repo: 'unsloth/y',
      path,
      name: path,
      state,
      received: 1,
      total: 100,
      percent,
      // every file of a repo carries the repo's one figure
      run: { received: percent, total: 100, percent },
    }) as const;

  it('says the repo`s run, the same for each of its files, and «у черзі» before the first byte', () => {
    expect(afloatWords([download('queued', 0)]).get('unsloth/y')).toBe(
      w().web.shared.lib.hubSlot.queued,
    );
    const both = afloatWords([download('queued', 42), download('downloading', 42, 'small.gguf')]);
    expect(both.get('unsloth/y')).toBe('42%');
    expect(afloatWords([{ ...download('queued', 0), catalog: 'loras' }]).size).toBe(0);
  });

  it('shows that word, with no button, instead of the download icon of the recommended quant', () => {
    const repo = llmRepo('unsloth/y');
    expect(llmCard(repo, ctx).action).toBe('download');
    const card = llmCard(repo, { ...ctx, afloat: new Map([['unsloth/y', '42%']]) });
    expect([card.word, card.action, card.running]).toEqual(['42%', null, true]);
  });
});

describe('a row whose quants none is the studio’s pick for this PC', () => {
  it('says «Оберіть квант» in place of the button, and nothing once a quant is here or on a phone', () => {
    const none = llmRepo('unsloth/y', { recommended: undefined, quantCount: 5 });
    const card = llmCard(none, ctx);
    expect([card.word, card.action, card.size]).toEqual([
      w().web.shared.lib.hubWords.pickQuant,
      null,
      '',
    ]);
    expect(llmCard({ ...none, installed: true }, ctx).word).toBeNull();
    expect(llmCard(none, { ...ctx, phone: true }).word).toBeNull();
    expect(llmCard({ ...none, quantCount: undefined }, ctx).word).toBeNull();
  });
});

describe('llmRowView in a switched language', () => {
  it('words a repo seen before in the language the window speaks now', async () => {
    const repo = { ...llmRepo('x/y'), vision: true };
    const hint = () => llmRowView(repo).facts.find((fact) => fact.icon === 'preview')?.hint;
    expect(hint()).toBe(w().web.entities.llm.row.seesImages);
    await setLanguage('en', ['en-GB']);
    try {
      expect(hint()).toBe(w().web.entities.llm.row.seesImages);
      expect(hint()).toBe('Sees images');
    } finally {
      await setLanguage('uk', ['uk-UA']);
    }
    expect(hint()).toBe(w().web.entities.llm.row.seesImages);
  });
});
