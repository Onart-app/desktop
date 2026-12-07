import { describe, expect, it } from 'vitest';

import { makeFixedClock } from '../../system/testing/index.ts';
import { makeFakeMaterialSource, makeMemoryMaterialStore } from '../testing/index.ts';
import { makeMaterialIcons, MATERIAL_LIST_DAYS } from './material-icons.ts';

import type { MaterialIcon } from '@onart/contracts';

const ICONS: MaterialIcon[] = [
  { name: 'flight', tags: ['plane'], categories: ['Transit'] },
  { name: 'rocket', tags: ['space'], categories: [] },
  { name: 'anchor', tags: [], categories: [] },
];

const DAY = 24 * 60 * 60 * 1000;

function world(options: { worn?: (string | null)[]; room?: number } = {}) {
  const clock = makeFixedClock('2026-01-01T00:00:00Z');
  const source = makeFakeMaterialSource(ICONS);
  const store = makeMemoryMaterialStore(options.room);
  const icons = makeMaterialIcons({ source, store, clock, worn: () => options.worn ?? [] });
  const later = (days: number): void => {
    clock.set(new Date(clock.now().getTime() + days * DAY).toISOString());
  };
  return { source, store, icons, later };
}

describe('material icons', () => {
  it('fetches the list once and keeps it for the refresh period, then asks again', async () => {
    const { source, icons, later } = world();
    await icons.list();
    await icons.list();
    expect(source.listCalls()).toBe(1);
    later(MATERIAL_LIST_DAYS + 1);
    await icons.list();
    expect(source.listCalls()).toBe(2);
  });

  it('serves the kept list when Google cannot be reached, and refuses as offline when none is kept', async () => {
    const { source, icons, later } = world();
    source.offline(true);
    await expect(icons.list()).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'offline' },
    });
    source.offline(false);
    await icons.list();
    later(MATERIAL_LIST_DAYS + 1);
    source.offline(true);
    expect((await icons.list()).map((icon) => icon.name)).toEqual(['flight', 'rocket', 'anchor']);
  });

  it('answers null and fetches nothing for a glyph the list does not hold, and keeps a drawing it fetched', async () => {
    const { source, icons } = world();
    expect(await icons.glyph('teleport')).toBeNull();
    expect(source.glyphCalls()).toEqual([]);
    const svg = await icons.glyph('flight');
    expect(svg).toContain('<path d="');
    source.offline(true);
    expect(await icons.glyph('flight')).toBe(svg);
    expect(source.glyphCalls()).toEqual(['flight']);
  });

  it('refuses a name that is no Material name before anything is read', async () => {
    const { source, icons } = world();
    await expect(icons.glyph('../list')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(source.listCalls()).toBe(0);
  });

  it('trims the others to the room it has but never the glyphs a workspace wears', async () => {
    const { store, icons } = world({ worn: ['material:flight', 'star', null], room: 1 });
    await icons.glyph('flight');
    await icons.glyph('rocket');
    await icons.glyph('anchor');
    expect(store.glyphs()).toEqual(['flight', 'anchor']);
  });
});
