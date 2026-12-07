import { describe, expect, it } from 'vitest';

import { hasEntry, withEntryFirst, withoutEntry } from './path-entry.ts';

const ENTRY = 'E:\\Studio\\.cache\\onart-cmd';

describe('withEntryFirst', () => {
  it('puts the entry first and leaves the rest of the text alone, %VARS% included', () => {
    const path = '%USERPROFILE%\\bin;C:\\Tools;;D:\\x';
    expect(withEntryFirst(path, ENTRY)).toBe(`${ENTRY};${path}`);
  });

  it('moves an entry that stands elsewhere to the front, the other copy’s folder staying behind it', () => {
    expect(withEntryFirst(`C:\\a;${ENTRY.toUpperCase()};C:\\b`, ENTRY)).toBe(
      `${ENTRY};C:\\a;C:\\b`,
    );
  });

  it('adds no second ; and is the entry alone for an empty text', () => {
    expect(withEntryFirst(';C:\\a', ENTRY)).toBe(`${ENTRY};C:\\a`);
    expect(withEntryFirst('', ENTRY)).toBe(ENTRY);
  });

  it('returns the text itself when the entry is first already, in any case, quoted or with a trailing backslash', () => {
    for (const path of [`${ENTRY.toUpperCase()};C:\\a`, `"${ENTRY}";C:\\a`, `${ENTRY}\\;C:\\b`]) {
      expect(withEntryFirst(path, ENTRY)).toBe(path);
    }
  });
});

describe('withoutEntry', () => {
  it('takes the entry out wherever it stands and keeps the order and the other entries', () => {
    expect(withoutEntry(`C:\\a;${ENTRY};%X%\\b`, ENTRY)).toBe('C:\\a;%X%\\b');
    expect(withoutEntry(ENTRY.toLowerCase(), ENTRY)).toBe('');
    expect(withoutEntry(`${ENTRY};C:\\a`, ENTRY)).toBe('C:\\a');
  });

  it('returns a text without the entry as it was', () => {
    expect(withoutEntry('C:\\a;;C:\\b;', ENTRY)).toBe('C:\\a;;C:\\b;');
  });

  it('undoes withEntryFirst', () => {
    const path = 'C:\\a;%USERPROFILE%\\b';
    expect(withoutEntry(withEntryFirst(path, ENTRY), ENTRY)).toBe(path);
    expect(hasEntry(withEntryFirst(path, ENTRY), ENTRY)).toBe(true);
  });
});
