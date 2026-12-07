import { builtInProfileSteps } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { TEMPLATE_ENTRIES } from './index.ts';

/** The models their makers distilled to one step count, by id: what the catalog must mark and how many steps each runs. */
const DISTILLED: Record<string, number> = {
  'flux1-schnell': 4,
  'hidream-i1-dev': 28,
  'hidream-i1-fast': 16,
  'image-qwen-image-2-1-turbo-t2i': 8,
  'sdxl-turbo': 1,
  'z-image-turbo': 8,
};

describe.each(TEMPLATE_ENTRIES.map((entry) => [entry.manifest.id, entry.manifest] as const))(
  'the steps of %s',
  (id, manifest) => {
    const range = manifest.advanced?.steps;
    const steps = builtInProfileSteps(manifest.defaults.steps, {
      min: range?.[0] ?? manifest.defaults.steps,
      max: range?.[1] ?? manifest.defaults.steps,
    });

    it('are the rule’s from its Standard, inside its range, in all three built-in profiles', () => {
      expect(range).toBeDefined();
      expect(manifest.profiles.sketch.steps).toBe(steps.sketch);
      expect(manifest.profiles.standard.steps).toBe(steps.standard);
      expect(manifest.profiles.detail.steps).toBe(steps.detail);
      for (const value of Object.values(steps)) {
        expect(value).toBeGreaterThanOrEqual(range?.[0] ?? Infinity);
        expect(value).toBeLessThanOrEqual(range?.[1] ?? -Infinity);
      }
    });

    it('run its makers’ count alone, with the source, when the model is distilled, and take a range otherwise', () => {
      const count = DISTILLED[id];
      if (count === undefined) {
        expect(manifest.catalog?.distilled).toBeUndefined();
        expect(range?.[0]).toBeLessThan(range?.[1] ?? 0);
        return;
      }
      expect(manifest.catalog?.distilled?.steps).toBe(count);
      expect(manifest.catalog?.distilled?.source).toMatch(/^https:\/\//);
      expect(range?.slice(0, 2)).toEqual([count, count]);
      expect(Object.values(steps)).toEqual([count, count, count]);
    });
  },
);

describe('the catalog', () => {
  it('holds every distilled model the table names', () => {
    const ids = new Set(TEMPLATE_ENTRIES.map((entry) => entry.manifest.id));
    expect(Object.keys(DISTILLED).filter((id) => !ids.has(id))).toEqual([]);
  });
});
