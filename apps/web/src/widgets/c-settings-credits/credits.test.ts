import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { packageCount, packagesMatching, TECHNOLOGIES, thanksFirst } from './credits.ts';

import type { ThirdPartyPackage } from '@onart/contracts';

const pkg = (name: string, license: string): ThirdPartyPackage => ({
  name,
  version: '1.0.0',
  license,
  url: 'https://example.org',
  source: 'npm',
});
const PACKAGES = [pkg('vue', 'MIT'), pkg('sharp', 'Apache-2.0'), pkg('zod', 'MIT')];

const CREDITS = [...thanksFirst(), ...TECHNOLOGIES];

describe('the projects at the top', () => {
  it('name the licence the generated list names for the same package, so the hand list cannot drift', () => {
    const { packages } = JSON.parse(
      readFileSync(
        join(import.meta.dirname, '..', '..', '..', 'public', 'third-party.json'),
        'utf8',
      ),
    ) as { packages: readonly ThirdPartyPackage[] };
    const generated = new Map(packages.map((entry) => [entry.name.toLowerCase(), entry.license]));
    const shared = CREDITS.filter((credit) => generated.has(credit.name.toLowerCase()));
    expect(shared.map((credit) => credit.name)).toEqual(
      expect.arrayContaining(['Vue', 'Hono', 'sharp']),
    );
    for (const credit of shared) {
      expect(credit.license, credit.name).toBe(generated.get(credit.name.toLowerCase()));
    }
  });
});

describe('the full list', () => {
  it('filters by name or licence, every word of the query, whatever the case', () => {
    const names = (query: string) => packagesMatching(PACKAGES, query).map((p) => p.name);
    expect(names('')).toEqual(['vue', 'sharp', 'zod']);
    expect(names('  ')).toEqual(['vue', 'sharp', 'zod']);
    expect(names('MIT')).toEqual(['vue', 'zod']);
    expect(names('apache sharp')).toEqual(['sharp']);
    expect(names('apache vue')).toEqual([]);
  });

  it('counts the part a filter leaves, and nothing while the whole list shows', () => {
    expect(packageCount(285, 285)).toBeUndefined();
    expect(packageCount(3, 285)).toBe(w().web.widgets.cSettingsCredits.packages.matches(3, 285));
  });
});
