import { GITHUB_API_BASE } from '@onart/infra';
import { describe, expect, it } from 'vitest';

import { productionUpdate, UPDATE_API_VARIABLE, updateApiBase } from './update.ts';

describe('the release API’s address', () => {
  it('is GitHub’s unless a proof run points it at an https address or at this PC, and any other address is ignored', () => {
    const given = (value: string | undefined) => updateApiBase({ [UPDATE_API_VARIABLE]: value });

    expect(given(undefined)).toBe(GITHUB_API_BASE);
    expect(given('https://api.example.test/')).toBe('https://api.example.test');
    expect(given('http://127.0.0.1:4455/ignored/path')).toBe('http://127.0.0.1:4455');
    expect(given('http://example.test')).toBe(GITHUB_API_BASE);
    expect(given('file:///C:/feed')).toBe(GITHUB_API_BASE);
    expect(given('not an address')).toBe(GITHUB_API_BASE);
  });

  it('gives no door to a studio started with a port of its own, whatever the variable says', () => {
    expect(
      productionUpdate(
        { portPinned: true },
        { mode: 'packaged' },
        { [UPDATE_API_VARIABLE]: 'https://x.test' },
      ),
    ).toBeUndefined();
  });

  it('gives a feed to the installed app only: the dev copy reports none', () => {
    expect(productionUpdate({ portPinned: false }, { mode: 'dev' }, {})).toBeUndefined();
    expect(productionUpdate({ portPinned: false }, { mode: 'packaged' }, {})).toBeDefined();
  });
});
