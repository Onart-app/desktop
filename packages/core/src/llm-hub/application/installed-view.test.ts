import { describe, expect, it } from 'vitest';

import { makeLlmInstalledView } from './installed-view.ts';

const SHA = 'a'.repeat(64);
const FILE = { path: 'M-Q6_K.gguf', bytes: 100, sha256: SHA };

describe('the installed view', () => {
  it('matches a file by its hash under any name', () => {
    const view = makeLlmInstalledView([{ id: 'my/name.gguf', bytes: 100, sha256: SHA }]);
    expect(view.nameOf('a/b', FILE)).toBe('my/name.gguf');
  });

  it('matches the planned id at the same size while the hash is unknown, and calls any other occupant outdated', () => {
    const planned = 'hf/a/b/M-Q6_K.gguf';
    expect(makeLlmInstalledView([{ id: planned, bytes: 100 }]).nameOf('a/b', FILE)).toBe(planned);
    expect(
      makeLlmInstalledView([{ id: planned, bytes: 100 }]).outdatedOf('a/b', FILE),
    ).toBeUndefined();
    expect(makeLlmInstalledView([{ id: planned, bytes: 99 }]).nameOf('a/b', FILE)).toBeUndefined();
    expect(makeLlmInstalledView([{ id: planned, bytes: 99 }]).outdatedOf('a/b', FILE)).toBe(
      planned,
    );
    expect(
      makeLlmInstalledView([{ id: planned, bytes: 100, sha256: 'b'.repeat(64) }]).outdatedOf(
        'a/b',
        FILE,
      ),
    ).toBe(planned);
  });

  it('matches a file placed by hand by file name and size while its hash is unknown, and only then', () => {
    const placed = { id: 'my/M-q6_k.GGUF', bytes: 100 };

    expect(makeLlmInstalledView([placed]).nameOf('a/b', FILE)).toBe(placed.id);
    expect(makeLlmInstalledView([{ ...placed, bytes: 99 }]).nameOf('a/b', FILE)).toBeUndefined();
    expect(
      makeLlmInstalledView([{ ...placed, id: 'my/N.gguf' }]).nameOf('a/b', FILE),
    ).toBeUndefined();
    expect(
      makeLlmInstalledView([{ ...placed, sha256: 'b'.repeat(64) }]).nameOf('a/b', FILE),
    ).toBeUndefined();
    expect(makeLlmInstalledView([{ ...placed, repo: 'c/d' }]).nameOf('a/b', FILE)).toBeUndefined();
  });

  it('ignores case in ids, and a path the studio would refuse', () => {
    const view = makeLlmInstalledView([{ id: 'HF/A/B/m-q6_k.GGUF', bytes: 100 }]);
    expect(view.nameOf('a/b', FILE)).toBe('HF/A/B/m-q6_k.GGUF');
    expect(view.nameOf('a/b', { ...FILE, path: 'x:y.gguf' })).toBeUndefined();
  });

  it('knows a repo by its origin or by its folder, not by a longer sibling name', () => {
    const view = makeLlmInstalledView([
      { id: 'x.gguf', bytes: 1, repo: 'Owner/Name' },
      { id: 'hf/a/b/sub/M.gguf', bytes: 1 },
    ]);
    expect(view.hasRepo('owner/name')).toBe(true);
    expect(view.hasRepo('a/b')).toBe(true);
    expect(view.hasRepo('a/b-more')).toBe(false);
    expect(view.hasRepo('c/d')).toBe(false);
  });

  it('sees a projector in a folder', () => {
    const view = makeLlmInstalledView([
      { id: 'hf/a/b/mmproj-F16.gguf', bytes: 1, projector: true },
      { id: 'hf/c/d/model.gguf', bytes: 1 },
    ]);
    expect(view.hasProjectorIn('hf/a/b')).toBe(true);
    expect(view.hasProjectorIn('HF/A/B')).toBe(true);
    expect(view.hasProjectorIn('hf/c/d')).toBe(false);
  });

  it('names the quants that pair a projector: the one beside them, and the one their origin records', () => {
    const view = makeLlmInstalledView([
      { id: 'hf/a/b/mmproj-F16.gguf', bytes: 1, projector: true, sha256: 'aa' },
      { id: 'hf/a/b/M-Q4.gguf', bytes: 1 },
      { id: 'hf/a/b/M-Q8.gguf', bytes: 1 },
      { id: 'hf/c/d/N.gguf', bytes: 1, pairSha256: 'aa' },
      { id: 'hf/e/f/O.gguf', bytes: 1 },
    ]);

    expect(view.quantsOf('hf/a/b/mmproj-F16.gguf').sort()).toEqual([
      'M-Q4.gguf',
      'M-Q8.gguf',
      'N.gguf',
    ]);
    expect(view.quantsOf('hf/x/mmproj-F16.gguf')).toEqual([]);
  });
});
