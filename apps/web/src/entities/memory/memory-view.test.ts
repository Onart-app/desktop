import { w } from '../../shared/i18n/index.ts';
import { describe, expect, it } from 'vitest';

import { fakeMemory, fakeMemoryPart } from '../../testing/fake-memory.ts';
import { rowOf } from './memory-rows.ts';
import {
  failedWordOf,
  footOf,
  groupsOf,
  idleNoteOf,
  helperHintOf,
  memoryLights,
  modelCaptionOf,
  modelDownloadPercent,
  pillWord,
} from './memory-view.ts';

import type { MemoryPart } from '@onart/contracts';

const KEY = 'StubUnet:0123456789abcdef';
const diffusion = fakeMemoryPart({ key: KEY, role: 'diffusion', name: 'Qwen-Image 2.1' });
const encoder = fakeMemoryPart({
  key: 'TextEnc:1111111111111111',
  role: 'textEncoder',
  name: 'Кодувальник тексту',
  sizeMb: 8900,
});
const helper = fakeMemoryPart({ key: 'llm', role: 'llm', name: 'gemma-4-12b', sizeMb: 9300 });
/** A helper model's part belongs to no image model. */
const cutout = fakeMemoryPart({
  key: 'Cutout:4444444444444444',
  role: 'cutout',
  name: 'RMBG',
  models: [],
});

const NO_ROOM = { needMb: 8400, freeMb: 4400, canOffload: false };

/** A held part in VRAM. */
const heldIn = (part: MemoryPart, over: Partial<MemoryPart> = {}): MemoryPart => ({
  ...part,
  state: 'loaded',
  place: 'vram',
  vramMb: part.sizeMb,
  ...over,
});

/** The pill reads `text` over `parts`, never with « з ». */
const pillReads = (_: string, parts: MemoryPart[], text: string): void => {
  expect(pillWord(fakeMemory({ parts }))?.text).toBe(text);
  // never a fraction of the parts («2 of 3»)
  expect(pillWord(fakeMemory({ parts }))?.text).not.toMatch(/\d\s\S+\s\d/);
};

describe('the pill word (no «з»)', () => {
  it.each([
    ['nothing held', [diffusion], 'Не завантажено'],
    ['the chosen model in VRAM', [heldIn(diffusion)], 'Qwen-Image 2.1'],
    ['only the encoder held', [diffusion, heldIn(encoder)], 'Частково'],
    ['only the helper held', [heldIn(helper)], 'Асистент'],
    // the tools of «Обробка» are not part of the chosen model: held whole, the pill names it with them still out
    ['only a processing tool held, the model out', [diffusion, heldIn(cutout)], 'Обробка'],
    // not the chosen model, but ours and in memory: the pill names it, never «Не завантажено»
    [
      'a model that is not the chosen one held',
      [
        diffusion,
        { ...heldIn(diffusion, { key: 'Other:2222222222222222', name: 'Stub' }), chosen: false },
      ],
      'Stub',
    ],
    [
      'no room in RAM',
      [{ ...diffusion, room: { ...NO_ROOM, holders: [], note: 'no-ram' as const } }],
      'Бракує RAM',
    ],
    ['a load running', [{ ...diffusion, state: 'loading' as const }], 'Завантаження…'],
  ])('%s', pillReads);

  it.each([
    ['the helper and a tool held', [heldIn(helper), heldIn(cutout)], 'Асистент'],
    // the chosen model is out; a held encoder of another model says «Частково», never its file's name
    [
      'an encoder that is not the chosen one held alone',
      [diffusion, { ...heldIn(encoder, { name: 'Qwen3-VL' }), chosen: false }],
      'Частково',
    ],
    [
      'the model whole with its encoder, the helper out',
      [heldIn(diffusion, { models: ['qwen'] }), heldIn(encoder, { models: ['qwen'] }), helper],
      'Qwen-Image 2.1',
    ],
    [
      'the model with its encoder still out',
      [heldIn(diffusion, { models: ['qwen'] }), { ...encoder, models: ['qwen'] }],
      'Частково',
    ],
    [
      'no room for the model',
      [
        {
          ...diffusion,
          room: { ...NO_ROOM, holders: [{ who: 'others' as const, mb: 1, names: [] }] },
        },
      ],
      'Немає місця у VRAM',
    ],
    ['a failed part', [{ ...diffusion, state: 'failed' as const }], 'Не завантажилось'],
  ])('%s', pillReads);
});

describe('the window’s groups', () => {
  it('list no row for the helper’s part before a helper is chosen, and keep the group’s head', () => {
    // the studio makes the part from the start: its bare id for a name, no weight, nothing in memory
    const bare = fakeMemoryPart({
      key: 'llm',
      role: 'llm',
      name: 'llm',
      sizeMb: null,
      sizeFrom: 'estimate',
    });
    const groups = groupsOf(fakeMemory({ parts: [diffusion, bare] }));
    expect(groups.map((group) => [group.type, group.parts.length])).toEqual([
      ['diffusion', 1],
      ['llm', 0],
    ]);
  });

  it('put a part by its load type, not its role: a SeedVR2 diffusion loader sits with the helper models', () => {
    const seedvr2 = fakeMemoryPart({
      key: 'diffusion:5eed5eed5eed5eed',
      role: 'diffusion',
      loadType: 'aux',
      name: 'seedvr2_3b',
    });
    const groups = groupsOf(fakeMemory({ parts: [diffusion, seedvr2] }));
    expect(groups.map((group) => [group.type, group.parts.map((part) => part.key)])).toEqual([
      ['diffusion', [diffusion.key]],
      ['aux', [seedvr2.key]],
    ]);
  });

  it('list the helper as a row once it is named, held, parked or failed', () => {
    const named = fakeMemoryPart({ key: 'llm', role: 'llm', name: 'gemma-4-12b', sizeMb: null });
    const bare = { ...named, name: 'llm' };
    for (const part of [named, { ...bare, state: 'failed' as const }, { ...bare, parked: true }]) {
      expect(groupsOf(fakeMemory({ parts: [part] }))[0]?.parts).toHaveLength(1);
    }
  });
});

describe('the foot', () => {
  it('draws «Усе з памʼяті» only while a part of ours is held, loading or waiting; the bare engine and a part out of memory draw none', () => {
    const bare = fakeMemoryPart({ key: 'llm', role: 'llm', name: 'llm', sizeMb: null });
    expect(footOf(fakeMemory({ parts: [diffusion, bare] })).unloadAll).toBeNull();
    // the engine is up with nothing of ours in memory
    expect(
      footOf(
        fakeMemory({ parts: [diffusion], engine: { state: 'ready', absent: null, alert: null } }),
      ).unloadAll,
    ).toBeNull();
    // a parked helper is out of memory: it does not count
    const parked = fakeMemoryPart({ key: 'llm', role: 'llm', name: 'Qwen', parked: true });
    expect(footOf(fakeMemory({ parts: [parked] })).unloadAll).toBeNull();
    for (const part of [
      heldIn(diffusion),
      { ...diffusion, state: 'loading' as const },
      { ...encoder, state: 'waiting' as const },
    ]) {
      expect(footOf(fakeMemory({ parts: [part] })).unloadAll).toEqual({ disabled: null });
    }
  });

  it('refuses «Усе з памʼяті» while a job holds a part, and while the backend is lost', () => {
    const job = heldIn(diffusion, { use: { kind: 'job', jobId: 'job_0000000001', loras: 0 } });
    expect(footOf(fakeMemory({ parts: [job] })).unloadAll).toEqual({
      disabled: w().web.entities.memory.place.jobRuns,
    });
    expect(footOf(fakeMemory({ parts: [heldIn(diffusion)] }), true).unloadAll).toEqual({
      disabled: w().common.noLink,
    });
    // the idle countdown of a part is a line of its row's tooltip
    const idle = heldIn(diffusion, { idle: { toRamAt: '2026-10-17T10:52:00.000Z', outAt: null } });
    expect(idleNoteOf(idle)).toMatch(
      new RegExp(`^${w().web.entities.memory.view.idleRam('\\d\\d:\\d\\d')}$`),
    );
  });
});

describe('the word of a failed part a job waits for', () => {
  it('is the row’s own word for it, and none while the parts it waits for did not fail', () => {
    const failed = { ...diffusion, state: 'failed' as const };
    const memory = fakeMemory({ parts: [failed, encoder] });
    expect(failedWordOf(memory, [KEY])).toBe(rowOf(failed).word);
    expect(failedWordOf(memory, [encoder.key])).toBeNull();
    expect(failedWordOf(memory, undefined)).toBeNull();
    expect(failedWordOf(undefined, [KEY])).toBeNull();
  });
});

describe('the top bar’s RAM and VRAM lights', () => {
  const lightsOf = (...parts: MemoryPart[]) => memoryLights(fakeMemory({ parts }));
  const loading = (part: MemoryPart, over: Partial<MemoryPart> = {}): MemoryPart => ({
    ...part,
    state: 'loading',
    ...over,
  });

  it('is grey on both with nothing held, and with no reading', () => {
    expect(lightsOf(diffusion)).toEqual({ ram: 'empty', vram: 'empty' });
    expect(memoryLights(undefined)).toEqual({ ram: 'empty', vram: 'empty' });
  });

  it.each([
    ['a part in VRAM', heldIn(diffusion), { ram: 'empty', vram: 'held' }],
    [
      'a part in RAM',
      heldIn(diffusion, { place: 'ram', vramMb: 0 }),
      { ram: 'held', vram: 'empty' },
    ],
    [
      'an encoder on the CPU',
      heldIn(encoder, { device: 'cpu', place: 'ram' }),
      { ram: 'held', vram: 'empty' },
    ],
    ['a part held in parts', heldIn(diffusion, { place: 'split' }), { ram: 'held', vram: 'held' }],
    ['the helper in VRAM', heldIn(helper), { ram: 'empty', vram: 'held' }],
  ])('lights what holds a model: %s', (_name, part, lights) => {
    expect(lightsOf(part)).toEqual(lights);
  });

  it('pulses the memory a load goes to, over a hold, and counts nothing the engine holds on its own', () => {
    expect(lightsOf(loading(diffusion))).toEqual({ ram: 'empty', vram: 'loading' });
    expect(lightsOf(loading(diffusion, { placement: 'ram' }))).toEqual({
      ram: 'loading',
      vram: 'empty',
    });
    expect(lightsOf(heldIn(helper), loading(diffusion))).toEqual({ ram: 'empty', vram: 'loading' });
    expect(lightsOf({ ...diffusion, state: 'waiting' })).toEqual({ ram: 'empty', vram: 'loading' });
    expect(lightsOf({ ...heldIn(diffusion), untracked: true })).toEqual({
      ram: 'empty',
      vram: 'empty',
    });
  });
});

describe('the stale helper’s hint', () => {
  it('names the helper as «Асистент», the word its cell’s toasts use', () => {
    expect(helperHintOf(heldIn(helper, { stale: true }), 'idle')).toBe(
      w().web.entities.memory.view.helperStale('gemma-4-12b'),
    );
  });
});

describe('the word of the «Модель» cell', () => {
  const none = { filesMissing: false, downloads: [] };

  it('says how far the download of the model’s files is, before anything else', () => {
    // the figure is the studio's for the whole download, of the file that runs
    const downloads = [
      { state: 'queued', run: { percent: 0 } },
      { state: 'downloading', run: { percent: 19 } },
    ] as const;
    expect(modelCaptionOf({ filesMissing: true, downloads })).toBe(
      w().web.entities.memory.view.downloading('19%'),
    );
  });

  it('says the files are missing, else nothing: memory is the button’s tooltip, never the cell’s word', () => {
    expect(modelCaptionOf({ ...none, filesMissing: true })).toBe(
      w().web.shared.lib.engineWords.modelFilesMissingShort,
    );
    expect(modelCaptionOf(none)).toBeNull();
  });

  it('gives the download’s percent whole, null with none on the chain', () => {
    expect(modelDownloadPercent([{ state: 'downloading', run: { percent: 25 } }])).toBe(25);
    expect(modelDownloadPercent([])).toBeNull();
  });
});
