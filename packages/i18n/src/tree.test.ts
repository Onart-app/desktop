import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { en } from './en/index.ts';
import { uk } from './uk/index.ts';

/** The mirror files of one language, relative to its folder, `/`-separated, without `.ts`. */
const mirrors = (language: string): string[] => {
  const root = join(import.meta.dirname, language);
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== 'index.ts')
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(root.length + 1)
        .replaceAll('\\', '/')
        .replace(/\.ts$/, ''),
    )
    .sort();
};

/** The key path a mirror file is registered under: `web/widgets/c-gallery` is `web.widgets.cGallery`. */
const keysOf = (mirror: string): string[] =>
  mirror
    .split('/')
    .map((part) => part.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()));

const registered = (tree: object, mirror: string): boolean => {
  let node: unknown = tree;
  for (const key of keysOf(mirror)) {
    if (typeof node !== 'object' || node === null || !(key in node)) {
      return false;
    }
    node = (node as Record<string, unknown>)[key];
  }
  return true;
};

describe('the two trees', () => {
  it('hold the same mirror files, each registered in its language index', () => {
    const files = mirrors('uk');
    expect(mirrors('en')).toEqual(files);
    expect(files.filter((file) => !registered(uk, file))).toEqual([]);
    expect(files.filter((file) => !registered(en, file))).toEqual([]);
  });
});
