import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  isWithinFolder,
  makeGalleryRebase,
  planGalleryMove,
  rebaseFrameDocument,
  rebaseSidecarText,
  sidecarTextWithFiles,
} from './gallery-paths.ts';

import type { Project } from '@onart/contracts';

const project = (slug: string, root: string): Project => ({
  id: `prj_${slug.padEnd(10, '0').slice(0, 10)}`,
  slug,
  name: slug,
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: pathPairFromWindows(root),
  createdAt: '2026-10-17T08:00:00.000Z',
});

describe('isWithinFolder', () => {
  it('compares Windows paths without case and separator noise', () => {
    expect(isWithinFolder('E:\\Gallery\\a', 'e:/gallery/')).toBe(true);
    expect(isWithinFolder('E:\\Gallery', 'E:\\gallery')).toBe(true);
    expect(isWithinFolder('E:\\Gallery2', 'E:\\Gallery')).toBe(false);
    expect(isWithinFolder('E:\\', 'E:\\Gallery')).toBe(false);
  });
});

describe('makeGalleryRebase', () => {
  const rebase = makeGalleryRebase('E:\\Gallery', 'F:\\New\\Pics\\');

  it('puts the rest of the path under the new folder', () => {
    expect(rebase('E:\\Gallery\\fern\\woman\\a_s1.png')).toBe(
      'F:\\New\\Pics\\fern\\woman\\a_s1.png',
    );
    expect(rebase('e:/gallery/fern')).toBe('F:\\New\\Pics\\fern');
    expect(rebase('E:\\Gallery')).toBe('F:\\New\\Pics');
  });

  it('leaves paths outside the old gallery alone', () => {
    expect(rebase('E:\\Gallery2\\x')).toBeUndefined();
    expect(rebase('D:\\other')).toBeUndefined();
  });
});

describe('planGalleryMove', () => {
  const projects = [
    project('a', 'E:\\Gallery\\a'),
    project('b', 'E:\\Gallery\\b'),
    project('c', 'D:\\elsewhere\\c'),
    project('nested', 'E:\\Gallery\\a\\inner'),
  ];

  it('moves the projects inside the gallery and copies the outermost roots once', () => {
    const plan = planGalleryMove(projects, 'E:\\Gallery', 'F:\\New');
    expect(plan.moved.map((one) => one.slug)).toEqual(['a', 'b', 'nested']);
    expect(plan.roots).toEqual(['E:\\Gallery\\a', 'E:\\Gallery\\b', 'E:\\Gallery\\_trash']);
  });

  it('counts a project whose root is the gallery itself', () => {
    const plan = planGalleryMove([project('whole', 'E:\\Gallery')], 'e:\\gallery\\', 'F:\\New');
    expect(plan.roots).toEqual(['E:\\Gallery']);
  });

  it.each([
    ['the same folder', 'E:\\Gallery', 'e:/gallery/', 'inside'],
    ['a folder inside it', 'E:\\Gallery', 'E:\\Gallery\\new', 'inside'],
    ['a folder that holds it', 'E:\\Gallery', 'E:\\', 'holds'],
  ])('refuses %s', (_name, from, to, reason) => {
    expect(() => planGalleryMove(projects, from, to)).toThrow(
      expect.objectContaining({
        code: 'INVALID_INPUT',
        details: { key: 'to', reason, what: 'gallery' },
      }) as Error,
    );
  });

  it('refuses a gallery nobody keeps frames in', () => {
    expect(() => planGalleryMove(projects, 'G:\\none', 'F:\\New')).toThrow(
      expect.objectContaining({ code: 'INVALID_INPUT', details: { key: 'from' } }) as Error,
    );
  });
});

describe('rebaseFrameDocument and rebaseSidecarText', () => {
  const rebase = makeGalleryRebase('E:\\Gallery', 'F:\\New');
  const document = {
    id: 'frm_0000000001',
    prompt: 'E:\\Gallery stays in a prompt',
    files: {
      image: pathPairFromWindows('E:\\Gallery\\a\\t\\x.png'),
      sidecar: pathPairFromWindows('E:\\Gallery\\a\\t\\x.json'),
    },
  };

  it('moves both file pairs, wsl form included, and keeps every other key', () => {
    expect(rebaseFrameDocument(document, rebase)).toEqual({
      ...document,
      files: {
        image: { win: 'F:\\New\\a\\t\\x.png', wsl: '/mnt/f/New/a/t/x.png' },
        sidecar: { win: 'F:\\New\\a\\t\\x.json', wsl: '/mnt/f/New/a/t/x.json' },
      },
    });
  });

  it('answers undefined when nothing lies in the old gallery or there is no files block', () => {
    expect(
      rebaseFrameDocument({ files: { image: pathPairFromWindows('D:\\x.png') } }, rebase),
    ).toBe(undefined);
    expect(rebaseFrameDocument({ id: 'x' }, rebase)).toBeUndefined();
    expect(rebaseFrameDocument('text', rebase)).toBeUndefined();
  });

  it('rewrites a sidecar as indented JSON and leaves other text alone', () => {
    const text = rebaseSidecarText(JSON.stringify(document), rebase);
    expect(text.endsWith('}\n')).toBe(true);
    expect(JSON.parse(text)).toMatchObject({ files: { image: { win: 'F:\\New\\a\\t\\x.png' } } });
    expect(rebaseSidecarText('not json', rebase)).toBe('not json');
    expect(rebaseSidecarText('{"a":1}', rebase)).toBe('{"a":1}');
  });

  it('sets a sidecar’s files and its recorded move to where the row says, and leaves a current one as it is', () => {
    const files = {
      image: 'F:\\New\\a\\t\\x.png',
      sidecar: 'F:\\New\\a\\t\\x.json',
      moving: { image: 'F:\\New\\_trash\\x.png', sidecar: 'F:\\New\\_trash\\x.json' },
    };
    const stale = { ...document, moving: { image: 'E:\\old\\x.png', sidecar: 'E:\\old\\x.json' } };
    const text = sidecarTextWithFiles(JSON.stringify(stale), files);
    expect(JSON.parse(text)).toMatchObject({
      files: { image: { win: files.image }, sidecar: { win: files.sidecar } },
      moving: files.moving,
    });
    expect(sidecarTextWithFiles(text, files)).toBe(text);
    expect(sidecarTextWithFiles('not json', files)).toBe('not json');
  });
});
