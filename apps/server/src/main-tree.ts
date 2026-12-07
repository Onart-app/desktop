import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * The main tree of the repo at `root`: a linked worktree's `.git` is a file naming
 * `<main>/.git/worktrees/<name>`; the repo itself otherwise. The installed engine, the models and the user's data live only in
 * the main tree, so a studio started from a worktree — the user's dev mode — runs that tree's code on them. A file of its own,
 * with no dependency: the tooling under `scripts/` reads it without loading the server.
 */
export const mainTreeOf = (root: string): string => {
  const dotGit = join(root, '.git');
  if (!existsSync(dotGit) || statSync(dotGit).isDirectory()) {
    return root;
  }
  const gitdir = /^gitdir: (.+)$/m.exec(readFileSync(dotGit, 'utf8'))?.[1]?.trim();
  return gitdir === undefined ? root : resolve(root, gitdir, '..', '..', '..');
};
