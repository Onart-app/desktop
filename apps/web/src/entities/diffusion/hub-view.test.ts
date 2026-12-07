import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { demoCatalog, entriesOf } from '../../testing/diffusion-catalog.ts';
import { catalogStatus, rowSlot, rowView } from './catalog-view.ts';
import { hubFileRows } from './hub-view.ts';

import type { DiffusionDetail, DiffusionEntry, DiffusionHub } from '@onart/contracts';

const PC = { gpuTotalMb: 24 * 1024, ramMb: 64 * 1024 };
const base = (): DiffusionEntry => {
  const [first] = entriesOf(demoCatalog(), []);
  if (first === undefined) {
    throw new Error('no demo entry');
  }
  return first;
};

/** A row of a Hugging Face repo: what the studio answers for it, over the demo catalog's first model. */
const repoRow = (
  hub: Partial<DiffusionHub>,
  over: Partial<DiffusionEntry> = {},
): DiffusionEntry => ({
  ...base(),
  id: 'hf-acme-model-0123abcd',
  source: 'hub',
  provider: 'huggingface',
  card: 'acme/model',
  suggested: undefined,
  hub: {
    repo: 'acme/model',
    state: 'runs',
    runnable: 1,
    likes: 1200,
    downloads: 34_000,
    ...hub,
  },
  ...over,
});

describe('the row of a Hugging Face repo', () => {
  it('that runs says how it fits, with no «not verified» mark, and has the likes and downloads', () => {
    const view = rowView(repoRow({ family: 'sdxl', labels: { sdxl: 'SDXL' }, adult: true }), PC);
    expect(view.marks.map((mark) => mark.icon)).toEqual(['fit', 'adults']);
    expect([view.stats.likes, view.stats.downloads]).toEqual([
      expect.stringContaining('1,2'),
      expect.stringContaining('34'),
    ]);
    expect(view.facts.find((fact) => fact.icon === 'model-diffusion')?.text).toBe('SDXL');
    expect(view.provider).toBe('huggingface');
  });

  it('that cannot run has one quiet icon with its reason, and an engine update its own', () => {
    const part = rowView(
      repoRow(
        { state: 'refused', refusal: 'part' },
        { unbuilt: 'reason', cause: { code: 'lora' } },
      ),
      PC,
    );
    expect(part.marks).toEqual([
      { icon: 'unbuilt', label: w().web.entities.diffusion.cause.lora, tone: 'quiet' },
    ]);
    const engine = rowView(
      repoRow({ state: 'refused', refusal: 'engine' }, { unbuilt: 'update' }),
      PC,
    );
    expect(engine.marks[0]?.icon).toBe('engine-update');
    const choose = rowView(repoRow({ state: 'choose' }, { unbuilt: 'unread' }), PC);
    expect(choose.marks[0]?.icon).toBe('unread');
  });

  it('that waits for a token is locked, and one not yet read draws no mark', () => {
    expect(rowView(repoRow({ state: 'gated', needsKey: 'huggingface' }), PC).marks[0]?.icon).toBe(
      'lock',
    );
    expect(rowView(repoRow({ state: 'pending' }), PC).marks).toEqual([]);
  });

  it('has no button, only the size of what it takes once it runs', () => {
    expect(rowSlot(repoRow({}), undefined, { phone: false })).toMatchObject({ action: null });
    expect(rowSlot(repoRow({ state: 'pending' }), undefined, { phone: false }).size).toBe('');
  });
});

describe('the status line of a list that Hugging Face did not answer', () => {
  it('says how the list stands when it is not fresh, and nothing when it is', () => {
    const page = { total: 4, hidden: 0, gpu: { totalMb: 1 } };
    expect(catalogStatus({ ...page, fetch: { state: 'fresh' } })).toHaveLength(1);
    expect(catalogStatus({ ...page, fetch: { state: 'failed' } })).toHaveLength(2);
  });
});

describe('the files of a repo’s page', () => {
  const detail = (hubFiles: DiffusionDetail['hubFiles']): DiffusionDetail =>
    ({
      ...repoRow({}),
      hubFiles,
      gpu: { totalMb: PC.gpuTotalMb },
      ramMb: PC.ramMb,
    }) as DiffusionDetail;

  it('gives a file that runs its fit and need, and a file that cannot its reason as the word', () => {
    const rows = hubFileRows(
      detail([
        { path: 'a.safetensors', bytes: 7e9, state: 'runs', fit: 'full', needMb: 9000 },
        {
          path: 'te.safetensors',
          bytes: 9e9,
          state: 'refused',
          reason: 'a reason',
          cause: { code: 'lora' },
        },
      ]),
    );
    expect(rows[0]).toMatchObject({
      fit: 'full',
      action: null,
      word: null,
      need: expect.any(String) as unknown,
    });
    const lora = w().web.entities.diffusion.cause.lora;
    expect(rows[1]).toMatchObject({ word: lora, hint: lora });
    expect(rows[1]).not.toHaveProperty('fit');
  });

  it('marks the file the card stands for only when another file runs too', () => {
    const files = (second: boolean): DiffusionDetail['hubFiles'] => [
      { path: 'a.safetensors', bytes: 7e9, state: 'runs', fit: 'full', needMb: 9000, chosen: true },
      { path: 'b.safetensors', bytes: 9e9, state: second ? 'runs' : 'refused' },
    ];
    expect(hubFileRows(detail(files(true)))[0]).toMatchObject({
      word: expect.any(String) as unknown,
    });
    expect(hubFileRows(detail(files(false)))[0]).toMatchObject({ word: null });
  });
});
