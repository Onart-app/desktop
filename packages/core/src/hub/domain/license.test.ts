import { describe, expect, it } from 'vitest';

import { licenseClassField, licenseClassOf } from './license.ts';

describe('licenseClassOf', () => {
  it.each([
    ['apache-2.0', 'yes'],
    [' MIT ', 'yes'],
    ['llama3.1', 'restricted'],
    ['flux-1-dev-non-commercial-license', 'no'],
    ['cc-by-nc-4.0', 'no'],
    ['other', 'unknown'],
  ] as const)('reads %s as %s', (code, klass) => {
    expect(licenseClassOf(code)).toBe(klass);
  });

  it.each([
    ['civitai-sell', 'yes'],
    ['civitai-use', 'outputs'],
    ['civitai-none', 'no'],
  ] as const)('reads the Civitai code %s as %s', (code, klass) => {
    expect(licenseClassOf(code)).toBe(klass);
  });

  it('adds the field only for a repo that names a licence', () => {
    expect(licenseClassField(undefined)).toEqual({});
    expect(licenseClassField('mit')).toEqual({ licenseClass: 'yes' });
  });
});
