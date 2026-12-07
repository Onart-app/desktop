import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { dropGitEnv } from './clean-env.ts';
import { git } from './common.ts';

describe('dropGitEnv', () => {
  it('removes every GIT_ variable in place, whatever its case, and nothing else', () => {
    const env: Record<string, string | undefined> = {
      GIT_DIR: 'x',
      GIT_INDEX_FILE: 'y',
      git_work_tree: 'z',
      GITHUB_TOKEN: 'kept',
      PATH: 'kept',
    };
    expect(dropGitEnv(env)).toBe(env);
    expect(env).toEqual({ GITHUB_TOKEN: 'kept', PATH: 'kept' });
  });

  it('keeps the ceiling variable, which names no repository', () => {
    const env: Record<string, string | undefined> = {
      GIT_CEILING_DIRECTORIES: 'c',
      GIT_DIR: 'x',
    };
    expect(dropGitEnv(env)).toEqual({ GIT_CEILING_DIRECTORIES: 'c' });
  });
});

describe('the temp folder of a test lies inside the real repository', () => {
  it('a git run in a fresh folder there finds no repository, raw or through run()', () => {
    const folder = mkdtempSync(join(tmpdir(), 'no-repo-'));
    try {
      const raw = spawnSync('git', ['rev-parse', '--git-dir'], { cwd: folder, encoding: 'utf8' });
      expect(raw.status).not.toBe(0);
      expect(raw.stderr).toMatch(/not a git repository/i);
      const ran = git(folder, ['rev-parse', '--git-dir']);
      expect(ran.status).not.toBe(0);
      expect(ran.stderr).toMatch(/not a git repository/i);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
