import { describe, expect, it } from 'vitest';

import { makeZip } from './make-zip.ts';
import { openZip } from './zip-reader.ts';

const text = (bytes: Uint8Array | undefined): string => new TextDecoder().decode(bytes);

describe('openZip', () => {
  it('reads deflated and stored files and lists no folders', () => {
    const zip = openZip(
      makeZip({ 'pkg/a.json': '{"a":1}'.repeat(50), 'pkg/b.txt': 'plain', 'pkg/dir/': '' }, [
        'pkg/b.txt',
      ]),
    );
    expect(zip.names.toSorted()).toEqual(['pkg/a.json', 'pkg/b.txt']);
    expect(text(zip.read('pkg/a.json'))).toBe('{"a":1}'.repeat(50));
    expect(text(zip.read('pkg/b.txt'))).toBe('plain');
    expect(zip.read('pkg/none')).toBeUndefined();
  });

  it('refuses bytes that are no zip, and a file whose content does not match its checksum', () => {
    expect(() => openZip(new TextEncoder().encode('not a zip at all, just text'))).toThrow(
      /damaged/,
    );
    const bytes = makeZip({ 'x.txt': 'hello world' }, ['x.txt']);
    const at = new TextDecoder().decode(bytes).indexOf('hello world');
    bytes[at] = 0x48; // 'H'
    expect(() => openZip(bytes).read('x.txt')).toThrow(/checksum/);
  });
});
