/**
 * Where the words guard looks (`words-guard.test.ts`) and where the template lint rule applies: every source of the
 * product that can reach a person, with no condition. Light on purpose (it imports nothing): the ESLint config loads it.
 */
import { join } from 'node:path';

/** The repo (or worktree) root: this file sits in `scripts/checks`. */
export const REPO_ROOT = join(import.meta.dirname, '..', '..');

/** A folder (or one file) the guard reads, repo-relative, `/`-separated. */
export interface Scope {
  readonly kind: 'file' | 'folder';
  readonly path: string;
}

/** The folders of the guard: the SPA, the shell, the CLI, the server, core, infra, the contracts and the installer build. */
const WORDS_ROOTS: readonly string[] = [
  'apps/web/src',
  'apps/shell/src',
  'apps/cli/src',
  'apps/server/src',
  'packages/core/src',
  'packages/infra/src',
  'packages/contracts/src',
  'scripts/build-installer',
];

/** The scopes the guard and the template rule check: every root, whole. */
export const checkedScopes = (): Scope[] => WORDS_ROOTS.map((path) => ({ kind: 'folder', path }));
