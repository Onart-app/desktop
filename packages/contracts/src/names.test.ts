import { describe, expect, it } from 'vitest';

import { SlugSchema } from './ids.ts';
import {
  freeName,
  newProjectRoot,
  slugify,
  uniqueSlug,
  workspaceFolder,
  workspacePlace,
} from './names.ts';
import { PROJECT_NAME_MAX } from './project.ts';

describe('freeName', () => {
  it('numbers the base from 2 past the names taken, in any letter case', () => {
    expect(freeName([], 'New project')).toBe('New project');
    expect(freeName(['new PROJECT'], 'New project')).toBe('New project 2');
    expect(freeName(['New project', 'New project 2'], 'New project')).toBe('New project 3');
  });

  it('numbers from 1 when every name carries a number, skipping the ones taken in any letter case', () => {
    expect(freeName(['Main'], 'Space', { numbered: true })).toBe('Space 1');
    expect(freeName(['space 1', 'Space 3'], 'Space', { numbered: true })).toBe('Space 2');
  });

  it('clips the base, never the number, so a numbered name stays within the limit', () => {
    const base = 'ж'.repeat(PROJECT_NAME_MAX);
    const taken = [base];
    for (let n = 2; n <= 9; n += 1) {
      taken.push(freeName(taken, base));
    }
    const second = taken[1] ?? '';
    const tenth = freeName(taken, base);

    expect(second).toHaveLength(PROJECT_NAME_MAX);
    expect(second.endsWith(' 2')).toBe(true);
    expect(tenth.endsWith(' 10')).toBe(true);
    expect(tenth.length).toBeLessThanOrEqual(PROJECT_NAME_MAX);
  });
});

describe('project slugs', () => {
  it('turns a Ukrainian name into a slug', () => {
    // Ukrainian names as data: the transliteration is what is under test
    const names = [
      ['Банер-хвилі', 'baner-khvyli'],
      ['Іконки 12', 'ikonky-12'],
      ['Щасливий  маскот!', 'shchaslyvyi-maskot'],
    ] as const;
    for (const [name, slug] of names) {
      expect(slugify(name)).toBe(slug);
    }
  });

  it('falls back when no letter or digit is left, and respects the length limit', () => {
    expect(slugify('★ ★')).toBe('project');
    const long = slugify('а'.repeat(100));
    expect(long).toHaveLength(64);
  });

  it('never gives a Windows device name as a folder', () => {
    expect(slugify('CON')).toBe('con-project');
    expect(slugify('Nul')).toBe('nul-project');
    expect(slugify('com1')).toBe('com1-project');
    expect(slugify('LPT9')).toBe('lpt9-project');
    expect(slugify('com10')).toBe('com10');
    expect(slugify('console')).toBe('console');
  });

  it('numbers a slug that is taken', () => {
    expect(uniqueSlug('poster', new Set())).toBe('poster');
    expect(uniqueSlug('poster', new Set(['poster']))).toBe('poster-2');
    expect(uniqueSlug('poster', new Set(['poster', 'poster-2']))).toBe('poster-3');
    const full = 'a'.repeat(64);
    expect(uniqueSlug(full, new Set([full]))).toHaveLength(64);
  });
});

describe('project slugs as schema', () => {
  it('refuses a Windows device name, which a folder cannot be made of', () => {
    expect(SlugSchema.safeParse('con').success).toBe(false);
    expect(SlugSchema.safeParse('lpt9').success).toBe(false);
    expect(SlugSchema.safeParse('con-project').success).toBe(true);
    expect(SlugSchema.safeParse('console').success).toBe(true);
  });
});

describe('workspace folders', () => {
  it('is the name as a slug, `workspace` when nothing is left, numbered past the folders taken', () => {
    const work = 'Робота'; // a Ukrainian name as data: the transliteration is what is under test
    expect(workspaceFolder(work, new Set())).toBe('robota');
    expect(workspaceFolder('★', new Set())).toBe('workspace');
    expect(workspaceFolder(work, new Set(['robota', 'robota-2']))).toBe('robota-3');
    expect(workspaceFolder('CON', new Set())).toBe('con-workspace');
  });
});

describe('the place of a workspace', () => {
  const normal = { kind: 'normal', folder: 'robota', storageRoot: null } as const;

  it("is the user's own folder, else a subfolder of the gallery, else the gallery itself", () => {
    expect(workspacePlace(normal, 'E:\\gallery')).toBe('E:\\gallery\\robota');
    expect(workspacePlace(normal, 'E:\\gallery\\')).toBe('E:\\gallery\\robota');
    const own = { ...normal, storageRoot: { win: 'E:\\Fern', wsl: '/mnt/e/Fern' } };
    expect(workspacePlace(own, 'E:\\gallery')).toBe('E:\\Fern');
    const drive = { ...normal, storageRoot: { win: 'E:\\', wsl: '/mnt/e' } };
    expect(workspacePlace(drive, 'E:\\gallery')).toBe('E:\\');
    expect(workspacePlace({ ...normal, folder: null }, 'E:\\gallery')).toBe('E:\\gallery');
  });

  it('is none for the anonymous session', () => {
    expect(
      workspacePlace({ ...normal, kind: 'anonymous', folder: null }, 'E:\\gallery'),
    ).toBeNull();
  });

  it('gives a new project the first folder in the place that is not taken', () => {
    expect(newProjectRoot('E:\\gallery\\robota\\', 'poster')).toBe('E:\\gallery\\robota\\poster');
    const taken = new Set(['E:\\p\\poster', 'E:\\p\\poster-2']);
    expect(newProjectRoot('E:\\p', 'poster', (root) => taken.has(root))).toBe('E:\\p\\poster-3');
  });
});
