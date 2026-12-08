import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { labelOf, lineOf } from './disk-rows.ts';

import type { StorageItem } from '@onart/contracts';

const cacheRow = (name: string): StorageItem => ({
  key: name,
  kind: 'cache',
  label: name,
  place: name,
  folder: name,
  drive: 'E:',
  path: `E:\\data\\${name}`,
  bytes: 1,
  owner: 'studio',
  usedBy: [],
  lock: 'self-cleaning',
});

describe('the names of the cache rows', () => {
  it.each(['wheels', 'cache', 'logs', 'backups'] as const)(
    'says %s in words as the row name, and its second line does not say it again',
    (name) => {
      const words = w().web.entities.storage.places[name];
      expect(labelOf(cacheRow(name))).toBe(words);
      const line = lineOf(cacheRow(name), new Set());
      expect(line).not.toContain(words);
      expect(line).not.toContain(name);
    },
  );
});
