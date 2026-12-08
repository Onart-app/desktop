import { describe, expect, it } from 'vitest';

import { setLanguage, w } from '../../shared/i18n/index.ts';
import { entriesOf, demoCatalog } from '../../testing/diffusion-catalog.ts';
import {
  catalogContext,
  catalogStatus,
  diffusionEmptyKind,
  failureOf,
  rowSlot,
  rowView,
} from './catalog-view.ts';

import type { DiffusionCause, DiffusionEntry } from '@onart/contracts';

const rows = (): DiffusionEntry[] => entriesOf(demoCatalog(), []);
const row = (id: string): DiffusionEntry => {
  const found = rows().find((one) => one.id === id);
  if (found === undefined) {
    throw new Error(`no ${id}`);
  }
  return found;
};
const PC = { gpuTotalMb: 12 * 1024, ramMb: 64 * 1024 };
const NO_PC = { gpuTotalMb: null, ramMb: null };

const ON_PC = { phone: false };
const ON_PHONE = { phone: true };

describe('rowView', () => {
  it('marks the studio’s pick for this PC with the crown before the fit, never with a word', () => {
    const picked = { ...row('sd3.5-large'), suggested: true } as const;
    expect(rowView(picked, PC).marks.map((mark) => mark.icon)).toEqual([
      'recommended-file-filled',
      'fit',
    ]);
    expect(JSON.stringify(rowView(picked, PC).facts)).not.toContain(
      w().web.shared.lib.hubWords.recommendedModel,
    );
  });

  it('words the licence of the outputs-only model and leaves a missing parameter count as an empty column', () => {
    const anima = rowView(row('anima'), PC);
    expect(anima.facts[2]?.text).toBe(w().web.shared.lib.catalogQuery.licenses.outputs);
    const bare = rowView({ ...row('anima'), id: 'bare', params: undefined }, PC);
    expect(bare.facts.map((fact) => fact.slot).slice(0, 3)).toEqual([2, 3, 4]);
    const undated = rowView({ ...row('anima'), id: 'undated', date: undefined }, PC);
    expect(undated.facts.map((fact) => fact.slot).slice(0, 3)).toEqual([1, 2, 3]);
  });

  it('draws no fit mark without a GPU reading', () => {
    const entry = { ...row('flux-schnell'), fit: 'unknown' as const };
    expect(rowView(entry, NO_PC).marks).toEqual([]);
  });

  it('gives a fit mark the card of its need against the PC the answer was judged for', () => {
    const entry = { ...row('flux-schnell'), fit: 'partial' as const, needMb: 14_000 };
    const mark = rowView(entry, PC).marks.find((one) => one.icon === 'fit');
    // the card's VRAM is the card's total less the reserve; the RAM takes the rest of the need
    expect(mark?.fit?.bars.map((bar) => [bar.kind, bar.need])).toEqual([
      ['vram', 12 * 1024 - 1536],
      ['ram', 14_000 - (12 * 1024 - 1536)],
    ]);
  });

  it('keeps the words of a fit mark whose need or card is not known', () => {
    const entry = { ...row('flux-schnell'), fit: 'partial' as const };
    const markOf = (one: DiffusionEntry, pc: typeof PC | typeof NO_PC) =>
      rowView(one, pc).marks.find((mark) => mark.icon === 'fit');
    const noNeed = markOf({ ...entry, needMb: undefined }, PC);
    expect([noNeed?.tone, noNeed?.fit]).toEqual(['warn', undefined]);
    const noCard = markOf({ ...entry, needMb: 14_000 }, NO_PC);
    expect([noCard?.tone, noCard?.fit]).toEqual(['warn', undefined]);
  });

  it('gives the same objects for the same row and PC, and new ones when the PC changed', () => {
    const entry = row('flux-schnell');
    const first = rowView(entry, PC);
    expect(rowView(entry, { ...PC })).toBe(first);
    expect(rowView(entry, { gpuTotalMb: 8 * 1024, ramMb: 16 * 1024 })).not.toBe(first);
  });

  it('points the thumbnail at the 256 px preview', () => {
    expect(rowView(row('flux-schnell'), PC).thumb).toMatch(/^\/hub\/images\/[0-9a-f]{32}\?w=256$/);
    expect(
      rowView({ ...row('flux-schnell'), id: 'plain', thumb: undefined }, PC).thumb,
    ).toBeUndefined();
  });
});

describe('a template not built into a model', () => {
  const unbuilt: DiffusionEntry = {
    ...row('sd3.5-large'),
    id: 'future-model',
    label: 'Future Model',
    maker: 'ComfyUI',
    bytes: 0,
    missingBytes: 0,
    installed: 'none',
    unbuilt: 'The engine needs an update: no node FutureNode',
    cause: { code: 'engine-update', node: 'FutureNode' },
  };

  it('says its maker, and the reason only as the tooltip of its icon, with no memory mark', () => {
    const view = rowView(unbuilt, PC);
    expect(view.stats).toEqual({});
    expect(view.marks).toEqual([
      {
        icon: 'engine-update',
        tone: 'warn',
        label: w().web.entities.diffusion.cause.engineUpdate('FutureNode'),
      },
    ]);
    expect(view.facts).toEqual([
      {
        icon: 'developer',
        text: 'ComfyUI',
        hint: w().web.entities.diffusion.row.maker('ComfyUI'),
        slot: 2,
      },
    ]);
  });

  it('offers no install, on a PC or a phone', () => {
    expect(rowSlot(unbuilt, undefined, ON_PC)).toMatchObject({ action: null, size: '' });
    expect(rowSlot(unbuilt, undefined, ON_PHONE)).toMatchObject({ action: null, size: '' });
  });
});

describe('a model file of his own', () => {
  const own = (
    local: Partial<NonNullable<DiffusionEntry['local']>>,
    cause?: DiffusionCause,
  ): DiffusionEntry => ({
    ...row('sd3.5-large'),
    id: 'local-mine',
    source: 'local',
    provider: 'local',
    local: {
      file: 'mine.safetensors',
      folder: 'checkpoints',
      familyFrom: 'file',
      candidates: [],
      ...local,
    },
    ...(cause === undefined ? {} : { unbuilt: 'a reason', cause }),
  });

  it('carries the mark «не перевірено» until a frame made with it has finished here', () => {
    const icons = (entry: DiffusionEntry) => rowView(entry, PC).marks.map((mark) => mark.icon);
    expect(icons(own({ verified: false }))).toContain('unverified');
    expect(icons(own({ verified: true }))).not.toContain('unverified');
    // a catalog model has no such mark whatever it has drawn
    expect(icons(row('sd3.5-large'))).not.toContain('unverified');
    // a checkpoint installed from Hugging Face has it too, and loses it with its first frame
    const fetched = (verified: boolean): DiffusionEntry => ({
      ...row('sd3.5-large'),
      source: 'hub',
      verified,
    });
    expect(icons(fetched(false))).toContain('unverified');
    expect(icons(fetched(true))).not.toContain('unverified');
  });

  it('carries the mark on a model of no family too, whichever way it came', () => {
    const icons = (entry: DiffusionEntry) => rowView(entry, PC).marks.map((mark) => mark.icon);
    const noFamily = { familyFrom: 'none' } as const;
    expect(icons(own({ ...noFamily, verified: false }))).toContain('unverified');
    // a checkpoint installed from Hugging Face on the generic graph: no family in the index, no `local` block
    const generic: DiffusionEntry = {
      ...row('sd3.5-large'),
      id: 'hf-oldschool-realistic-vision-15',
      source: 'hub',
      verified: false,
    };
    expect(icons(generic)).toContain('unverified');
  });

  it('draws what it cannot run by the kind of its reason: a part or a format a quiet note, a family the engine waits for its update mark', () => {
    const mark = (refusal: 'part' | 'format' | 'engine' | undefined) =>
      rowView(own({ refusal }, { code: 'lora' }), PC).marks;
    expect(mark('part')).toEqual([
      { icon: 'unbuilt', tone: 'quiet', label: w().web.entities.diffusion.cause.lora },
    ]);
    expect(mark('format')[0]?.icon).toBe('unbuilt');
    expect(mark('engine')[0]?.icon).toBe('engine-update');
    expect(mark(undefined)[0]?.icon).toBe('unread');
  });
});

describe('rowSlot', () => {
  const entry = (patch: Partial<DiffusionEntry>): DiffusionEntry => ({
    ...row('flux-schnell'),
    ...patch,
  });

  it('offers the download with only the size still to fetch, even for a red row', () => {
    const slot = rowSlot(
      entry({ missingBytes: 12 * 1024 ** 3, installed: 'none' }),
      undefined,
      ON_PC,
    );
    expect(slot).toMatchObject({
      action: 'download',
      label: `${w().common.install} (12,0GB)`,
      size: '12,0GB',
      word: null,
    });
    expect(rowSlot(row('hidream-i1'), undefined, ON_PC).action).toBe('download');
  });

  it('offers the install on a Hugging Face repo that runs, and on no other state of one', () => {
    const repo = (state: 'runs' | 'refused' | 'gated', revision?: string): DiffusionEntry =>
      entry({
        id: 'hf-acme-finetune-0a1b2c3d',
        source: 'hub',
        hub: {
          repo: 'acme/finetune',
          state,
          runnable: 1,
          likes: 0,
          downloads: 0,
          ...(revision === undefined ? {} : { revision }),
        },
      });
    const sha = 'd'.repeat(40);
    expect(rowSlot(repo('runs', sha), undefined, ON_PC).action).toBe('download');
    expect(rowSlot(repo('runs'), undefined, ON_PC).action).toBeNull();
    expect(rowSlot(repo('refused', sha), undefined, ON_PC).action).toBeNull();
    expect(rowSlot(repo('gated', sha), undefined, ON_PC).action).toBeNull();
    expect(rowSlot(repo('runs', sha), undefined, ON_PHONE).action).toBeNull();
  });

  it('shows the white check and the whole set once it is here', () => {
    const slot = rowSlot(
      entry({ installed: 'complete', bytes: 11 * 1024 ** 3, missingBytes: 0 }),
      undefined,
      ON_PC,
    );
    expect(slot).toMatchObject({
      action: 'installed',
      label: w().common.installed,
      size: '11,0GB',
    });
  });

  it('shows the word and × while it is queued or runs, from the listing or from the catalog', () => {
    const queued = w().web.entities.diffusion.slot.queued;
    expect(rowSlot(entry({}), { word: queued }, ON_PC)).toMatchObject({
      word: queued,
      action: 'cancel',
    });
    expect(rowSlot(entry({}), { word: '42%' }, ON_PC)).toMatchObject({
      word: '42%',
      action: 'cancel',
    });
    expect(rowSlot(entry({ installed: 'downloading' }), undefined, ON_PC)).toMatchObject({
      word: null,
      action: 'cancel',
      label: w().common.stopDownload,
    });
  });

  it('says «не вдалося» with the reason in the hover after a failure, and still offers the download', () => {
    const lowDisk = w().web.shared.lib.hubWords.failure['low-disk'];
    expect(rowSlot(entry({}), { word: null, failure: lowDisk }, ON_PC)).toMatchObject({
      word: w().web.entities.diffusion.slot.failed,
      title: lowDisk,
      action: 'download',
    });
  });

  it('gives a phone the check and the word, never an action', () => {
    expect(rowSlot(entry({}), undefined, ON_PHONE).action).toBeNull();
    expect(rowSlot(entry({}), { word: '42%' }, ON_PHONE)).toMatchObject({
      word: '42%',
      action: null,
    });
    expect(rowSlot(entry({ installed: 'complete' }), undefined, ON_PHONE).action).toBe('installed');
  });
});

describe('the status line and the words', () => {
  it('counts the models and says what is missing, with no engine words', () => {
    const page = { total: 15, hidden: 0, gpu: { totalMb: 12_288 } };
    const { plural } = w().web.shared.lib;
    expect(catalogStatus(page)).toEqual([plural.modelCount(15)]);
    expect(catalogStatus({ ...page, gpu: null, total: 1 })).toEqual([
      plural.modelCount(1),
      w().web.entities.diffusion.row.noGpu,
    ]);
    // what the filters keep out follows the count
    expect(catalogStatus({ ...page, hidden: 4 })).toEqual([
      plural.modelCount(15),
      w().web.shared.lib.hubWords.hidden('4'),
    ]);
  });

  it('takes the PC out of a page', () => {
    expect(catalogContext({ gpu: { totalMb: 1 }, ramMb: 2 })).toEqual({ gpuTotalMb: 1, ramMb: 2 });
    expect(catalogContext({ gpu: null, ramMb: null })).toEqual({ gpuTotalMb: null, ramMb: null });
  });

  it('finds the failure of any file of a model by the session key and words its reason', () => {
    const failures = {
      'flux-schnell/vae/bf16': { reason: 'low-disk' },
      'other/x': { reason: 'http' },
    };
    expect(failureOf(failures, 'flux-schnell')).toBe(
      w().web.shared.lib.hubWords.failure['low-disk'],
    );
    expect(failureOf(failures, 'anima')).toBeUndefined();
  });
});

describe('diffusionEmptyKind', () => {
  it('is the network’s for a catalog with no rows that the user cut nothing of', () => {
    expect(diffusionEmptyKind(true, 0, [])).toBe('network');
  });

  it('keeps the user’s own cuts’ words, and says nothing before the first answer or beside rows', () => {
    expect(diffusionEmptyKind(true, 0, ['search'])).toBe('search');
    expect(diffusionEmptyKind(true, 0, ['filters'])).toBe('filters');
    // «Лише встановлені» over a catalog with nothing installed: the catalog's own words
    expect(diffusionEmptyKind(true, 0, ['installed'])).toBe('none');
    expect(diffusionEmptyKind(false, 0, [])).toBe('none');
    expect(diffusionEmptyKind(true, 3, [])).toBe('none');
  });
});

describe('rowView in a switched language', () => {
  it('words a row seen before in the language the window speaks now', async () => {
    const entry = row('anima');
    const maker = () => rowView(entry, PC).facts.find((fact) => fact.icon === 'developer')?.hint;
    const before = maker();
    expect(before).toBe(w().web.entities.diffusion.row.maker(entry.maker));
    await setLanguage('en', ['en-GB']);
    try {
      expect(maker()).toBe(`Maker: ${entry.maker}`);
      expect(maker()).not.toBe(before);
    } finally {
      await setLanguage('uk', ['uk-UA']);
    }
  });
});
