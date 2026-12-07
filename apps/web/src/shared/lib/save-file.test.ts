import { afterEach, describe, expect, it, vi } from 'vitest';

import { saveTextFile } from './save-file.ts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('saveTextFile', () => {
  it('clicks a temporary link named for the file and answers true', () => {
    const created = vi.fn(() => 'blob:skill');
    const revoked = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: created, revokeObjectURL: revoked });
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(`${this.download}|${this.href}`);
    });
    expect(saveTextFile('SKILL.md', '# text')).toBe(true);
    expect(clicked).toEqual(['SKILL.md|blob:skill']);
    expect(document.body.querySelector('a')).toBeNull();
  });

  it('answers false where the page cannot make a file address', () => {
    vi.stubGlobal('URL', {});
    expect(saveTextFile('SKILL.md', 'x')).toBe(false);
  });
});
