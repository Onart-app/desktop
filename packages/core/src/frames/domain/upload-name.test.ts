import { describe, expect, it } from 'vitest';

import { uploadBaseName } from './upload-name.ts';

describe('uploadBaseName', () => {
  it.each([
    ['photo.png', 'photo'],
    ['Photo 1.JPG', 'Photo 1'],
    ['archive.tar.gz', 'archive.tar'],
    ['no-extension', 'no-extension'],
    ['title v1.5 final', 'title v1.5 final'],
  ])('drops the last extension of %j', (name, base) => {
    expect(uploadBaseName(name)).toBe(base);
  });

  it('replaces reserved characters and control characters with a hyphen', () => {
    expect(uploadBaseName('a<b>c:d"e|f?g*h.png')).toBe('a-b-c-d-e-f-g-h');
    expect(uploadBaseName('a/b\\c.png')).toBe('a-b-c');
    expect(uploadBaseName('a\u0000b\u001fc\u007f.png')).toBe('a-b-c');
  });

  it('never keeps a path: a traversal collapses to the name', () => {
    expect(uploadBaseName('../../etc/passwd.png')).toBe('etc-passwd');
    expect(uploadBaseName('C:\\Users\\me\\a.png')).toBe('C--Users-me-a');
  });

  it('collapses whitespace runs and trims spaces, dots and hyphens at both ends', () => {
    expect(uploadBaseName('  my \t  big\n photo  .png')).toBe('my big photo');
    expect(uploadBaseName('--..__x__..--.png')).toBe('__x__');
    expect(uploadBaseName('name. .png')).toBe('name');
  });

  it('cuts to 80 code points and never inside a surrogate pair', () => {
    const long = `${'a'.repeat(79)}😀tail.png`;
    const cut = uploadBaseName(long);
    expect(Array.from(cut)).toHaveLength(80);
    expect(cut.endsWith('😀')).toBe(true);
    expect(uploadBaseName(`${'b'.repeat(120)}.png`)).toHaveLength(80);
    // the cut may leave an edge character: it is trimmed again
    expect(uploadBaseName(`${'c'.repeat(79)} d.png`)).toBe('c'.repeat(79));
  });

  it('marks a Windows device name, also with a dotted tail', () => {
    expect(uploadBaseName('CON.png')).toBe('CON-img');
    expect(uploadBaseName('nul.jpg')).toBe('nul-img');
    expect(uploadBaseName('Com3.webp')).toBe('Com3-img');
    expect(uploadBaseName('lpt9')).toBe('lpt9-img');
    expect(uploadBaseName('aux.old.png')).toBe('aux-img.old');
    expect(uploadBaseName('console.png')).toBe('console');
    expect(uploadBaseName('com10.png')).toBe('com10');
  });

  it('answers upload when nothing is left', () => {
    for (const name of ['', '.png', '...', ' - ', '???.png', '.']) {
      expect(uploadBaseName(name)).toBe('upload');
    }
  });

  it('keeps letters of any script, and composes them (NFC)', () => {
    expect(uploadBaseName('Σοφία λευκή.png')).toBe('Σοφία λευκή');
    expect(uploadBaseName('写真.jpg')).toBe('写真');
    expect(uploadBaseName('e\u0301.png')).toBe('\u00e9');
  });
});
