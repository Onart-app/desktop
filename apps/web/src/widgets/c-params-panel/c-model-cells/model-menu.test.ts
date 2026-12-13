import { describe, expect, it } from 'vitest';

import { priceMeta } from '../../../entities/cloud/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { modelFilesMissingText, roleWord } from '../../../shared/lib/index.ts';
import { FIND_MODEL_ROW, modelMenu } from './model-menu.ts';

import type { MenuEntry, MenuItem } from '../../../shared/ui/index.ts';

const qwen = { id: 'qwen', name: 'Qwen Image' };
const flux = { id: 'fal-flux', name: 'FLUX.1 [dev]', remote: { provider: 'fal', type: 'fal' } };

/** The pickable rows of a menu, in order. */
const itemsOf = (entries: readonly MenuEntry[]): MenuItem[] =>
  entries.filter((entry): entry is MenuItem => typeof entry !== 'string' && 'value' in entry);
const ids = (entries: readonly MenuEntry[]): string[] => itemsOf(entries).map((item) => item.value);

describe('the «Модель» menu', () => {
  it('shows the filter and the server group with its provider’s logo while this PC and the servers both have a model', () => {
    const menu = modelMenu([qwen, flux], 'all');

    expect(menu.filter).toBe(true);
    expect(ids(menu.entries)).toEqual(['qwen', 'fal-flux', FIND_MODEL_ROW]);
    expect(menu.entries.some((entry) => typeof entry === 'object' && 'head' in entry)).toBe(true);
    expect(itemsOf(menu.entries).find((item) => item.value === 'fal-flux')?.provider).toBe('fal');
  });

  it('shows a server model’s price on its row once the studio has read it, and none before', () => {
    const priced = {
      ...flux,
      remote: {
        provider: 'fal' as const,
        price: { amount: 0.025, unit: 'image' as const, currency: 'USD' as const },
      },
    };

    expect(itemsOf(modelMenu([qwen, priced], 'all').entries).map((item) => item.meta)).toEqual([
      undefined,
      priceMeta(priced.remote.price),
      undefined,
    ]);
    expect(itemsOf(modelMenu([qwen, flux], 'all').entries).map((item) => item.meta)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('shows no filter and no server head with this PC’s models only, whatever filter was chosen before', () => {
    const menu = modelMenu([qwen], 'servers');

    expect(menu.filter).toBe(false);
    expect(ids(menu.entries)).toEqual(['qwen', FIND_MODEL_ROW]);
    expect(menu.entries.some((entry) => typeof entry === 'object' && 'head' in entry)).toBe(false);
  });

  it('lists only the server models when the servers are chosen, and only this PC’s when this PC is', () => {
    expect(ids(modelMenu([qwen, flux], 'servers').entries)).toEqual(['fal-flux', FIND_MODEL_ROW]);
    expect(ids(modelMenu([qwen, flux], 'pc').entries)).toEqual(['qwen', FIND_MODEL_ROW]);
  });

  it('holds «Знайти модель» alone with no model listed', () => {
    expect(ids(modelMenu([], 'all').entries)).toEqual([FIND_MODEL_ROW]);
  });

  it('lists only the active provider’s models under its head with the count, and keeps no other provider’s row', () => {
    const route = {
      id: 'or-flux',
      name: 'FLUX.2 Pro',
      remote: { provider: 'openrouter', type: 'openrouter' },
    };
    const together = {
      id: 'tg-flux',
      name: 'FLUX.1 schnell',
      remote: { provider: 'together', type: 'together' },
    };
    const models = [qwen, flux, route, together];

    const menu = modelMenu(models, 'all', { active: 'openrouter' });

    expect(ids(menu.entries)).toEqual(['qwen', 'or-flux', FIND_MODEL_ROW]);
    expect(menu.entries).toContainEqual({ head: 'OpenRouter', provider: 'openrouter', count: 1 });
    // with the settings not yet arrived nothing is narrowed
    expect(ids(modelMenu(models, 'all').entries)).toEqual([
      'qwen',
      'fal-flux',
      'or-flux',
      'tg-flux',
      FIND_MODEL_ROW,
    ]);
  });

  it('lists a model whose set lacks a part grey and unpickable, its tooltip naming the missing part, and a whole one plain', () => {
    const lacking = {
      id: 'qwen-turbo',
      name: 'Qwen Turbo',
      files: {
        installed: 'partial' as const,
        bytes: 100,
        missingBytes: 40,
        missing: ['textEncoder'],
      },
    };
    const whole = {
      ...qwen,
      files: { installed: 'complete' as const, bytes: 100, missingBytes: 0 },
    };

    const items = itemsOf(modelMenu([whole, lacking], 'all').entries);

    expect(items.find((item) => item.value === 'qwen')?.disabled).toBeUndefined();
    const grey = items.find((item) => item.value === 'qwen-turbo');
    expect(grey?.disabled).toBe(true);
    expect(grey?.words).toBe(modelFilesMissingText(roleWord('textEncoder')));
  });

  it('stands the search only over twelve rows, and keeps the rows that hold every typed word, any order, case ignored', () => {
    const many = Array.from({ length: 13 }, (_, index) => ({
      id: `fal-${String(index)}`,
      name: index % 2 === 0 ? `FLUX.1 Kontext ${String(index)}` : `Recraft ${String(index)}`,
      remote: { provider: 'fal', type: 'fal' },
    }));

    expect(modelMenu(many.slice(0, 12), 'all', { query: 'flux' }).search).toBe(false);
    expect(ids(modelMenu(many.slice(0, 12), 'all', { query: 'flux' }).entries)).toHaveLength(13);

    const menu = modelMenu([qwen, ...many], 'all', { active: 'fal', query: 'kontext FLUX' });
    expect(menu.search).toBe(true);
    expect(ids(menu.entries)).toEqual([
      'fal-0',
      'fal-2',
      'fal-4',
      'fal-6',
      'fal-8',
      'fal-10',
      'fal-12',
      FIND_MODEL_ROW,
    ]);
  });

  it('says nothing was found when no row holds the words, and still offers «Знайти модель»', () => {
    const many = Array.from({ length: 13 }, (_, index) => ({
      id: `fal-${String(index)}`,
      name: `Model ${String(index)}`,
      remote: { provider: 'fal', type: 'fal' },
    }));

    const menu = modelMenu(many, 'all', { active: 'fal', query: 'zzz' });

    expect(ids(menu.entries)).toEqual([FIND_MODEL_ROW]);
    expect(menu.entries).toContainEqual({ head: w().common.nothingFound, note: true });
  });
});
