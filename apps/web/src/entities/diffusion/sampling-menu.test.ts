import { describe, expect, it } from 'vitest';

import { samplingEntries } from './sampling-menu.ts';

import type { MenuEntry, MenuItem } from '../../shared/ui/index.ts';

const items = (entries: readonly MenuEntry[]): MenuItem[] =>
  entries.filter((entry): entry is MenuItem => typeof entry === 'object' && 'value' in entry);

const heads = (entries: readonly MenuEntry[]): string[] =>
  entries.flatMap((entry) => (typeof entry === 'object' && 'head' in entry ? [entry.head] : []));

const INFO = {
  samplers: ['dpmpp_2m', 'euler', 'lcm', 'ddim'],
  schedulers: ['karras', 'simple'],
  suited: { samplers: ['dpmpp_2m', 'euler'], schedulers: ['karras'] },
};

describe('samplingEntries', () => {
  it('puts the model’s pick first with the crown, what suits it next, and the rest of the engine under a head', () => {
    const entries = samplingEntries(INFO, 'sampler');

    expect(items(entries).map((item) => item.value)).toEqual(['dpmpp_2m', 'euler', 'lcm', 'ddim']);
    expect(items(entries).filter((item) => item.icon === 'recommended-file')).toHaveLength(1);
    expect(items(entries)[0]?.icon).toBe('recommended-file');
    expect(entries.indexOf('sep')).toBe(2);
    expect(heads(entries)).toHaveLength(1);
  });

  it('draws one flat list, no head, where the lists are all the model has', () => {
    const entries = samplingEntries({ samplers: ['euler', 'heun'], schedulers: [] }, 'sampler');

    expect(heads(entries)).toEqual([]);
    expect(items(entries).map((item) => item.value)).toEqual(['euler', 'heun']);
  });

  it('gives words to the names we have words for and none to the others, and ends with the way back once the cell departs', () => {
    const entries = samplingEntries(INFO, 'sampler', 'lcm');
    const byName = new Map(items(entries).map((item) => [item.value, item]));

    expect(byName.get('euler')?.words).toBeDefined();
    expect(byName.get('lcm')?.words).toBeUndefined();
    expect(items(entries).at(-1)).toMatchObject({ action: true });
    expect(items(entries).at(-1)?.label).toContain('dpmpp_2m');
    expect(items(samplingEntries(INFO, 'sampler', 'dpmpp_2m')).some((item) => item.action)).toBe(
      false,
    );
  });
});
