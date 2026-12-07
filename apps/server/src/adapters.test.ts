import { variantFileName } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { buildAdapterRegistry } from './adapters.ts';

describe('the static adapter registry', () => {
  it('leaves the no-GPU stub out of an installed app, keeps every other model, and lists each once', () => {
    const idsOf = (mode: 'dev' | 'packaged'): string[] =>
      buildAdapterRegistry({ mode })
        .list()
        .map((adapter) => adapter.manifest.id);
    expect(idsOf('packaged')).toEqual(idsOf('dev').filter((id) => id !== 'stub'));
    expect(idsOf('dev')).toContain('stub');
    expect(new Set(idsOf('dev')).size).toBe(idsOf('dev').length);
  });

  it('pins no file name in one folder to two different hashes', () => {
    const pinned = new Map<string, { model: string; sha256: string }>();
    for (const { manifest } of buildAdapterRegistry({ mode: 'dev' }).list()) {
      for (const entry of Object.values(manifest.sources ?? {})) {
        for (const variant of entry.variants) {
          const key = `${entry.folder}/${variantFileName(variant)}`.toLowerCase();
          const seen = pinned.get(key);
          expect(
            seen === undefined || seen.sha256 === variant.sha256,
            `${key} is pinned by ${seen?.model ?? ''} and ${manifest.id} to two hashes`,
          ).toBe(true);
          pinned.set(key, { model: manifest.id, sha256: variant.sha256 });
        }
      }
    }
  });
});
