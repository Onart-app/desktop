import { describe, expect, it } from 'vitest';

import { AppError, ModelSourceSchema } from '@onart/contracts';

import {
  detailIsCurrent,
  downloadableFiles,
  imageCandidates,
  installPlace,
  pinnedUrl,
} from './files.ts';

const SHA = 'a'.repeat(64);
const REV = 'b'.repeat(40);

describe('downloadableFiles', () => {
  it('keeps the files of the extension that have a whole size and a hash, and nothing else', () => {
    const files = downloadableFiles(
      [
        { path: 'a.safetensors', bytes: 10, sha256: SHA },
        { path: 'Sub/B.SAFETENSORS', bytes: 20, sha256: SHA },
        { path: 'README.md', bytes: 5, sha256: SHA },
        { path: 'a.gguf', bytes: 5, sha256: SHA },
        { path: '.hidden/c.safetensors', bytes: 5, sha256: SHA },
        { path: 'zero.safetensors', bytes: 0, sha256: SHA },
        { path: 'half.safetensors', bytes: 1.5, sha256: SHA },
        { path: 'nosize.safetensors', sha256: SHA },
        { path: 'nohash.safetensors', bytes: 9 },
        { path: 'badhash.safetensors', bytes: 9, sha256: 'xyz' },
      ],
      '.safetensors',
    );

    expect(files.map((file) => file.path)).toEqual(['a.safetensors', 'Sub/B.SAFETENSORS']);
  });
});

/** The error `installPlace` throws for this input; fails the test when it does not throw. */
const pathRefusal = (repo: string, path: string): AppError => {
  try {
    installPlace(repo, path, '.safetensors');
  } catch (error) {
    if (error instanceof AppError) {
      return error;
    }
    throw error;
  }
  throw new Error(`installPlace accepted ${path}`);
};

describe('installPlace', () => {
  it('puts a file under hf/<owner>/<repo>, keeping the folders of the path', () => {
    expect(installPlace('owner/Repo', 'x.safetensors', '.safetensors')).toEqual({
      dir: 'hf/owner/Repo',
      name: 'x.safetensors',
    });
    expect(
      installPlace('owner/Repo', 'v2/lite/My Style (v2) ✓.safetensors', '.safetensors'),
    ).toEqual({
      dir: 'hf/owner/Repo/v2/lite',
      name: 'My Style (v2) ✓.safetensors',
    });
  });

  it('refuses every kind of path that is not a plain file of the catalog', () => {
    const rows: [string, string][] = [
      ['another extension', 'a.bin'],
      ['an empty name', 'dir/'],
      ['a colon', 'a:b.safetensors'],
      ['a star', 'a*.safetensors'],
      ['a quote', 'a".safetensors'],
      ['a pipe', 'a|b.safetensors'],
      ['a question mark', 'a?.safetensors'],
      ['angle brackets', '<a>.safetensors'],
      ['a backslash in the name', 'a\\b.safetensors'],
      ['a control character', 'a\u0007b.safetensors'],
      ['a device name', 'nul.safetensors'],
      ['a dotted device name', 'COM1.safetensors'],
      ['a dot folder', './a.safetensors'],
      ['a dot-dot folder', '../a.safetensors'],
      ['a deep dot-dot', 'a/../../b.safetensors'],
      ['an empty segment', 'a//b.safetensors'],
      ['a leading slash', '/a.safetensors'],
      ['a folder with a space', 'my folder/a.safetensors'],
      ['a folder with unicode', 'Ünï/a.safetensors'],
      ['a folder ending in a dot', 'a./b.safetensors'],
      ['a name ending in a dot', '.safetensors.'],
    ];
    for (const [kind, path] of rows) {
      const refusal = pathRefusal('o/r', path);

      expect(refusal.code, kind).toBe('CONFLICT');
      expect(refusal.details?.reason, kind).toBe('path');
    }
  });

  it('refuses a repo id that is not a plain folder name', () => {
    expect(pathRefusal('o/r.', 'a.safetensors').code).toBe('CONFLICT');
    expect(pathRefusal('o/..', 'a.safetensors').code).toBe('CONFLICT');
  });
});

describe('pinnedUrl', () => {
  it('encodes each segment and keeps the slashes', () => {
    expect(pinnedUrl('o/r', REV, 'dir/My File #1.safetensors')).toBe(
      `https://huggingface.co/o/r/resolve/${REV}/dir/My%20File%20%231.safetensors`,
    );
  });

  it('matches the pinned-URL rule of contracts', () => {
    const parsed = ModelSourceSchema.safeParse({
      url: pinnedUrl('o/r', REV, 'a (1)/b?.safetensors'),
      bytes: 1,
      sha256: SHA,
      folder: 'llm/hf/o/r',
    });
    expect(parsed.success).toBe(true);
  });
});

describe('imageCandidates', () => {
  const repo = 'o/r';
  const main = 'https://huggingface.co/o/r/resolve/main';

  it('pins widget pictures to the revision, with their prompts', () => {
    expect(
      imageCandidates({
        widget: [
          { prompt: 'a cat', image: `${main}/images/a.png` },
          { prompt: '-', image: `${main}/b.jpg` },
        ],
        siblings: [],
        repo,
        revision: REV,
      }),
    ).toEqual([
      { url: `https://huggingface.co/o/r/resolve/${REV}/images/a.png`, prompt: 'a cat' },
      { url: `https://huggingface.co/o/r/resolve/${REV}/b.jpg` },
    ]);
  });

  it('drops foreign hosts, other repos and non-images', () => {
    expect(
      imageCandidates({
        widget: [
          { image: 'https://evil.example/o/r/resolve/main/a.png' },
          { image: 'https://huggingface.co/x/y/resolve/main/a.png' },
          { image: 'https://huggingface.co.evil.example/o/r/resolve/main/a.png' },
          { image: `${main}/a.mp4` },
          { image: `${main}/../../x/y/resolve/main/a.png` },
          { image: `${main}/a.png?download=true` },
          { prompt: 'no picture' },
        ],
        siblings: [],
        repo,
        revision: REV,
      }),
    ).toEqual([]);
  });

  it('adds image siblings, preferring images/, samples/, assets/, without repeating a widget picture', () => {
    const urls = imageCandidates({
      widget: [{ image: `${main}/images/a.png` }],
      siblings: [
        { path: 'zeta.png' },
        { path: 'images/a.png' },
        { path: 'assets/c.webp' },
        { path: 'samples/b.JPG' },
        { path: 'images/d.jpeg' },
        { path: 'model.safetensors' },
        { path: '.cache/hidden.png' },
      ],
      repo,
      revision: REV,
    }).map((candidate) => candidate.url.replace(`https://huggingface.co/o/r/resolve/${REV}/`, ''));

    expect(urls).toEqual([
      'images/a.png',
      'images/d.jpeg',
      'samples/b.JPG',
      'assets/c.webp',
      'zeta.png',
    ]);
  });

  it('skips a repo file whose name says it is no sample, and keeps the widget pictures', () => {
    const urls = imageCandidates({
      widget: [{ image: `${main}/assets/logo.png` }],
      siblings: [
        { path: 'assets/qr.png' },
        { path: 'WeChat-Group.JPG' },
        { path: 'images/org-logo_2.webp' },
        { path: 'images/favicon.png' },
        { path: 'images/sample-1.png' },
        { path: 'images/iconic.png' },
        { path: 'logos/photo.png' },
      ],
      repo,
      revision: REV,
    }).map((candidate) => candidate.url.replace(`https://huggingface.co/o/r/resolve/${REV}/`, ''));

    expect(urls).toEqual([
      'assets/logo.png',
      'images/sample-1.png',
      'images/iconic.png',
      'logos/photo.png',
    ]);
  });

  it('lists every picture of the repo, not a first few', () => {
    const siblings = Array.from({ length: 12 }, (_, index) => ({
      path: `images/${String(index)}.png`,
    }));
    expect(imageCandidates({ widget: [], siblings, repo, revision: REV })).toHaveLength(12);
  });
});

describe('detailIsCurrent', () => {
  it('compares commits when the list gave one', () => {
    expect(
      detailIsCurrent({ detail: { sha: 'a' }, fetchedAt: 0, listed: { sha: 'a' }, now: 1e12 }),
    ).toBe(true);
    expect(
      detailIsCurrent({ detail: { sha: 'a' }, fetchedAt: 0, listed: { sha: 'b' }, now: 1 }),
    ).toBe(false);
  });

  it('falls back to a 24 h age when the list gave none', () => {
    const base = { detail: { sha: 'a' }, listed: {} };
    expect(detailIsCurrent({ ...base, fetchedAt: 1_000, now: 1_000 + 23 * 3_600_000 })).toBe(true);
    expect(detailIsCurrent({ ...base, fetchedAt: 1_000, now: 1_000 + 24 * 3_600_000 })).toBe(false);
  });
});
