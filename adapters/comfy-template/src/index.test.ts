import { describe, expect, it } from 'vitest';

import {
  loadEngineObjectInfo,
  TEMPLATE_ADAPTERS,
  TEMPLATE_ENTRIES,
  templateThumb,
} from './index.ts';

describe('the package', () => {
  it('lists an adapter per entry with unique ids, in id order', () => {
    const ids = TEMPLATE_ADAPTERS.map((adapter) => adapter.manifest.id);
    expect(ids).toEqual(TEMPLATE_ENTRIES.map((entry) => entry.manifest.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...ids].sort());
  });

  it('ships a WebP thumbnail per entry but Qwen-Image 2.1 (its picture comes from the index) and none for an unknown id', () => {
    const bare = TEMPLATE_ENTRIES.filter((entry) => templateThumb(entry.manifest.id) === undefined);
    expect(bare.map((entry) => entry.manifest.id)).toEqual(['qwen-image-2.1']);
    for (const entry of TEMPLATE_ENTRIES.filter((one) => !bare.includes(one))) {
      const bytes = templateThumb(entry.manifest.id);
      expect(bytes).toBeInstanceOf(Uint8Array);
      expect(String.fromCharCode(...(bytes?.subarray(0, 4) ?? []))).toBe('RIFF');
      expect(String.fromCharCode(...(bytes?.subarray(8, 12) ?? []))).toBe('WEBP');
    }
    expect(templateThumb('not-an-entry')).toBeUndefined();
  });

  it('reads the whole node list of the pinned engine: a spec for every class it has', async () => {
    const info = await loadEngineObjectInfo();
    expect(info.comfyui).toBe('0.44.2');
    expect(Object.keys(info.specs)).toEqual(info.classes);
    expect(info.specs.KSampler?.input.required).toBeDefined();
  });
});
