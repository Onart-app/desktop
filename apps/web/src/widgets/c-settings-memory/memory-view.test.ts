import { describe, expect, it } from 'vitest';

import { fakeMemoryPart } from '../../testing/fake-memory.ts';
import {
  MIXED,
  NEVER_STEP,
  idleRange,
  minutesOfStep,
  placeRowOf,
  stepOfMinutes,
} from './memory-view.ts';

import type { ChipPlace } from '../../entities/memory/index.ts';

const encoder = fakeMemoryPart({
  key: 'TextEnc:1111111111111111',
  role: 'textEncoder',
  name: 'x',
  models: ['qwen'],
});
const vae = fakeMemoryPart({ key: 'Vae:2222222222222222', role: 'vae', name: 'y' });
const helper = fakeMemoryPart({ key: 'llm', role: 'llm', name: 'Qwen', models: [] });
const names = new Map([
  [encoder.key, 'Кодувальник тексту'],
  [vae.key, 'VAE'],
]);

describe('the place row of a group', () => {
  it('reads the place the parts share, «Різне» when they differ, and the group’s own with no part', () => {
    const place = (ram: string[]) => (part: { key: string }) =>
      ram.includes(part.key) ? 'ram' : 'vram';
    expect(placeRowOf([encoder, vae], names, place([]), 'vram').value).toBe('vram');
    expect(placeRowOf([encoder, vae], names, place([vae.key]), 'vram').value).toBe(MIXED);
    expect(placeRowOf([], names, place([]), 'auto').value).toBe('auto');
  });

  it('gives a part that runs only on the CPU no chip and no vote, and a group of such parts no chip at all', () => {
    const cpu = { ...encoder, device: 'cpu' as const };
    const row = placeRowOf([cpu, vae], names, () => 'ram', 'vram');
    expect(row.value).toBe('ram');
    expect(row.chips.map((chip) => chip.key)).toEqual([vae.key]);
    expect(placeRowOf([cpu], names, () => 'ram', 'vram')).toEqual({ value: 'vram', chips: [] });
  });
});

describe('the places a chip offers (the manifest’s `cpu` mark decides «Процесор»)', () => {
  const placeAt = (place: ChipPlace) => () => place;
  const valuesOf = (entries: readonly unknown[] | undefined) =>
    entries?.map((entry) =>
      typeof entry === 'object' && entry !== null && 'value' in entry ? entry.value : '',
    );

  it('offers every part «Авто» and the two places, and a text encoder the processor only while its variant may run there', () => {
    const may = { ...encoder, cpuAllowed: true };
    const [withProcessor] = placeRowOf([may], names, placeAt('vram'), 'vram').chips;
    expect(valuesOf(withProcessor?.entries)).toEqual(['auto', 'vram', 'ram', 'cpu']);
    expect(withProcessor?.encoderOf).toBe('qwen');
    const [plain] = placeRowOf([encoder], names, placeAt('auto'), 'auto').chips;
    expect(valuesOf(plain?.entries)).toEqual(['auto', 'vram', 'ram']);
    expect(plain?.encoderOf).toBeUndefined();
  });

  it('keeps an encoder on the processor as a chip, and counts it as RAM for the group', () => {
    const onCpu = { ...encoder, device: 'cpu' as const, cpuAllowed: true };
    const row = placeRowOf([onCpu, vae], names, (part) => (part === onCpu ? 'cpu' : 'ram'), 'auto');
    expect(row.chips.map((chip) => chip.place)).toEqual(['cpu', 'ram']);
    expect(row.value).toBe('ram');
  });

  it('says where the assistant runs, and where every other part rests', () => {
    const row = placeRowOf([helper, vae], new Map(), placeAt('vram'), 'vram');
    expect(row.chips.map((chip) => chip.saying)).toEqual(['run', 'memory']);
  });
});

describe('the idle sliders rest on 1 to 60 minutes and end in «Ніколи»', () => {
  it('bounds «У RAM» by the «Вивантажити» time and «Вивантажити» by the «У RAM» time, and leaves a «Ніколи» side unbounded', () => {
    const whole = idleRange('toRam', null);
    expect(whole).toEqual(idleRange('out', null));
    expect(whole.min).toBe(1);
    expect(idleRange('toRam', 45)).toEqual({ min: whole.min, max: 45 });
    expect(idleRange('out', 45)).toEqual({ min: 45, max: whole.max });
  });

  it('reads a slider value: the last step is «Ніколи», a number is whole minutes put into the range', () => {
    const range = idleRange('toRam', 45);
    expect(minutesOfStep(NEVER_STEP, range)).toBeNull();
    expect(minutesOfStep(17.4, range)).toBe(17);
    expect(minutesOfStep(0, range)).toBe(range.min);
    expect(minutesOfStep(500, range)).toBe(45);
    expect(stepOfMinutes(null)).toBe(NEVER_STEP);
    expect(stepOfMinutes(30)).toBe(30);
  });
});
