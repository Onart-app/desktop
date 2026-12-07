import { largestAreaSide } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { TEMPLATE_ENTRIES, TEMPLATE_OVERLAY } from './index.ts';

/** What the test reads of an overlay row. */
interface OverlayRow {
  readonly id: string;
  readonly limits: { readonly maxPixels?: number };
  readonly maxPixelsSource?: string;
}

/** The longest side and the largest area each model's makers state (where they state one), by id: the size controls end there. */
const MAKERS: Record<string, { maxSide: number; maxPixels: number }> = {
  'qwen-image-2.1': { maxSide: 2752, maxPixels: 4_300_800 },
  'image-qwen-image-2-1-turbo-t2i': { maxSide: 2752, maxPixels: 4_300_800 },
};

/** The side and Деталь's long side every other local model's size ends at: what the model was reviewed at. */
const REVIEWED: Record<string, { maxSide: number; detail: number }> = {
  'anima-preview': { maxSide: 1536, detail: 1536 },
  'flux1-dev': { maxSide: 2048, detail: 2048 },
  'flux1-krea-dev': { maxSide: 2048, detail: 2048 },
  'flux1-schnell': { maxSide: 1536, detail: 1536 },
  'hidream-i1-dev': { maxSide: 1536, detail: 1536 },
  'hidream-i1-fast': { maxSide: 1536, detail: 1536 },
  'hidream-i1-full': { maxSide: 1536, detail: 1536 },
  omnigen2: { maxSide: 1536, detail: 1536 },
  'ovis-image': { maxSide: 2048, detail: 2048 },
  'sd35-large': { maxSide: 1536, detail: 1536 },
  'sdxl-base': { maxSide: 1536, detail: 1536 },
  'sdxl-turbo': { maxSide: 1024, detail: 1024 },
  'z-image-turbo': { maxSide: 2048, detail: 2048 },
};

describe.each(TEMPLATE_ENTRIES.map((entry) => [entry.manifest.id, entry.manifest] as const))(
  'the sizes of %s',
  (id, manifest) => {
    const limits = manifest.limits;

    it('end at its makers’ sides and pixels, else at the side it was reviewed at', () => {
      const maker = MAKERS[id];
      expect(limits?.maxSide).toBe(maker?.maxSide ?? REVIEWED[id]?.maxSide);
      expect(limits?.maxPixels).toBe(maker?.maxPixels);
      expect((limits?.maxSide ?? 1) % (limits?.multipleOf ?? 0)).toBe(0);
    });

    it('give Деталь the largest area side inside them, on the grid', () => {
      const grid = limits?.multipleOf ?? 1;
      const detail = manifest.profiles.detail.longSide;
      expect(detail).toBe(Math.floor(largestAreaSide(limits) / grid) * grid);
      expect(detail).toBe(id in MAKERS ? 2064 : REVIEWED[id]?.detail);
    });
  },
);

describe('the catalog', () => {
  it('draws «Стандарт» at 1280 for Qwen and at no more than 1024 for every other model', () => {
    for (const { manifest } of TEMPLATE_ENTRIES) {
      const side = manifest.profiles.standard.longSide;
      if (manifest.id in MAKERS) {
        expect(side, manifest.id).toBe(1280);
      } else {
        expect(side, manifest.id).toBeLessThanOrEqual(1024);
      }
    }
  });

  it('states the makers’ pixel count with the page that says so', () => {
    const rows = Object.values(TEMPLATE_OVERLAY) as readonly OverlayRow[];
    for (const id of Object.keys(MAKERS)) {
      const row = rows.find((one) => one.id === id);
      expect(row?.limits.maxPixels).toBe(MAKERS[id]?.maxPixels);
      expect(row?.maxPixelsSource).toMatch(/^https:\/\//);
    }
  });

  it('holds every model the tables name', () => {
    const ids = new Set(TEMPLATE_ENTRIES.map((entry) => entry.manifest.id));
    expect(Object.keys(REVIEWED).filter((id) => !ids.has(id))).toEqual([]);
    expect(Object.keys(MAKERS).filter((id) => !ids.has(id))).toEqual([]);
  });
});
