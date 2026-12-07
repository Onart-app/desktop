import { LORA_FIELDS } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { matchFilters } from '../../hub/index.ts';
import { loraFields, loraText } from './facets.ts';

import type { HubFile, HubRepo } from '@onart/contracts';

const repo = (name: string, over: Partial<HubRepo> = {}): HubRepo => ({
  repo: `acme/${name}`,
  author: 'acme',
  name,
  provider: 'huggingface',
  likes: 0,
  downloads: 0,
  kind: 'image',
  nsfw: false,
  fileCount: 1,
  installed: false,
  ...over,
});

const file = (compatibility: HubFile['compatibility']): HubFile => ({
  path: `${compatibility}.safetensors`,
  bytes: 10,
  sha256: 'a'.repeat(64),
  compatibility,
  state: { state: 'missing' },
});

const none = loraFields(() => undefined);

describe('loraFields', () => {
  it('mirror the contract list: the same ids, kinds, options and defaults, in the same order', () => {
    const core = none.map((field) => [
      field.id,
      field.kind,
      field.kind === 'single' ? field.options.map((option) => option.id) : undefined,
      field.kind === 'single' ? field.default : undefined,
    ]);
    const declared = LORA_FIELDS.map((field) => [
      field.id,
      field.kind,
      'options' in field ? [...field.options] : undefined,
      'default' in field ? field.default : undefined,
    ]);
    expect(core).toEqual(declared);
  });

  it('hides a repo only when every file the header judged is for another model', () => {
    const passes = (files: HubFile[] | undefined): boolean =>
      matchFilters(repo('r', files === undefined ? {} : { files }), {}, none);
    expect(passes(undefined)).toBe(true);
    expect(passes([file('incompatible')])).toBe(false);
    expect(passes([file('incompatible'), file('unchecked')])).toBe(true);
    expect(passes([file('incompatible'), file('compatible')])).toBe(true);
    expect(
      matchFilters(repo('r', { files: [file('incompatible')] }), { compat: 'any' }, none),
    ).toBe(true);
  });

  it('judges the base and the trigger words by what the build of the list knows', () => {
    const fields = loraFields((id) =>
      id === 'acme/a'
        ? { base: 'org/base-a', triggers: true, own: false }
        : { base: 'org/base-b', triggers: false, own: true },
    );
    const a = repo('a');
    const b = repo('b');
    expect(matchFilters(a, { base: ['org/base-a'] }, fields)).toBe(true);
    expect(matchFilters(b, { base: ['org/base-a'] }, fields)).toBe(false);
    expect(matchFilters(a, { triggers: 'has' }, fields)).toBe(true);
    expect(matchFilters(b, { triggers: 'has' }, fields)).toBe(false);
    // a repo the build did not see has no base
    expect(matchFilters(a, { base: ['org/base-a'] }, none)).toBe(false);
  });

  it('«Свої» keeps only the files that did not come from Hugging Face', () => {
    const fields = loraFields((id) => ({ base: '', triggers: false, own: id === 'acme/b' }));
    expect(matchFilters(repo('a'), { origin: 'own' }, fields)).toBe(false);
    expect(matchFilters(repo('b'), { origin: 'own' }, fields)).toBe(true);
    expect(matchFilters(repo('a'), {}, fields)).toBe(true);
  });

  it('matches the author and the licence, a repo with no licence matching none', () => {
    const licensed = repo('l', { license: 'mit' });
    expect(matchFilters(licensed, { license: ['mit'], author: ['acme'] }, none)).toBe(true);
    expect(matchFilters(repo('p'), { license: ['mit'] }, none)).toBe(false);
    expect(matchFilters(licensed, { author: ['other'] }, none)).toBe(false);
  });
});

describe('loraText', () => {
  it('joins the name, the author and the id the narrowing compares', () => {
    expect(loraText(repo('ink'))).toBe('inkacmeacme/ink');
  });
});
