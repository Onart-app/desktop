import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeMemoryPart } from '../../testing/fake-memory.ts';
import { heldIn } from '../../testing/memory-parts.ts';
import { namesOf } from './row-names.ts';
import { lineOf, rowOf } from './memory-rows.ts';
import { unitsOf } from './row-merge.ts';

const AT = '2026-10-17T10:00:00.000Z';

/** One of the two diffusion files of Ideogram v4 Int8: both are used by every frame. */
const ideogram = (key: string, file: string) =>
  fakeMemoryPart({
    key,
    role: 'diffusion',
    name: 'Ideogram v4 Int8',
    file,
    models: ['ideogram-v4-int8'],
    sizeMb: 8851,
  });
const MAIN = ideogram('Unet:aaaaaaaaaaaaaaaa', 'ideogram4_fp8_scaled.safetensors');
const UNCOND = ideogram('Unet:bbbbbbbbbbbbbbbb', 'ideogram4_unconditional_fp8_scaled.safetensors');

describe('one row per model and role', () => {
  it('reads a model with two diffusion files as one row: the sums, the files in the tooltip, both keys in its acts', () => {
    // the engine runs one network at a time and keeps the other in RAM: the row reads split, never as two loads
    const parts = [
      heldIn(MAIN, { vramMb: 8851 }),
      heldIn(UNCOND, { place: 'ram', ramMb: 8851, vramMb: 0 }),
    ];
    const [unit, ...rest] = unitsOf(parts);
    expect(rest).toEqual([]);
    const names = namesOf([unit?.part ?? MAIN], parts);
    const row = rowOf(unit?.part ?? MAIN, Date.parse(AT), names.get(MAIN.key), unit?.keys);
    expect([row.name, row.keys, row.split.map((one) => one.text)]).toEqual([
      'Ideogram v4 Int8',
      [MAIN.key, UNCOND.key],
      ['8,6GB', '8,6GB'],
    ]);
    expect(unit?.part.file).toBe(`${MAIN.file ?? ''}\n${UNCOND.file ?? ''}`);
    expect(row.action.memory?.act).toBe('unload');
  });

  it('says the least ready state of the parts, and a load’s share over all of them', () => {
    const loading = {
      ...UNCOND,
      state: 'loading' as const,
      loading: { phase: 'vram' as const, startedAt: AT, expectSec: 10, doneMb: 4000 },
    };
    const [unit] = unitsOf([heldIn(MAIN), loading]);
    const row = rowOf(unit?.part ?? MAIN, Date.parse(AT) + 5000, 'Ideogram v4 Int8', unit?.keys);
    expect(lineOf(row)).toBe(`${w().web.entities.memory.row.toVram} | 12,5GB / 17,3GB`);
    expect(row.action.memory?.act).toBe('cancel');
    // a part still out of memory keeps the row from reading as loaded
    const [partly] = unitsOf([heldIn(MAIN), UNCOND]);
    expect(rowOf(partly?.part ?? MAIN).action.memory?.act).toBe('load');
  });

  it('keeps parts of no model, or of different roles, apart', () => {
    const upscaler = (key: string) =>
      fakeMemoryPart({ key, role: 'upscaler', name: 'Remacri', models: [] });
    expect(
      unitsOf([upscaler('Up:aaaaaaaaaaaaaaaa'), upscaler('Up:bbbbbbbbbbbbbbbb')]).map(
        (unit) => unit.keys,
      ),
    ).toEqual([['Up:aaaaaaaaaaaaaaaa'], ['Up:bbbbbbbbbbbbbbbb']]);
    const encoder = fakeMemoryPart({
      key: 'TextEnc:cccccccccccccccc',
      role: 'textEncoder',
      name: 'Кодувальник',
      models: ['ideogram-v4-int8'],
    });
    expect(unitsOf([MAIN, encoder])).toHaveLength(2);
  });
});
