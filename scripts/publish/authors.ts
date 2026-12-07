/**
 * The author check of the public line: every commit's author and committer address is a GitHub noreply address
 * (`<id>+<login>@users.noreply.github.com`) or GitHub's own (`noreply@github.com`, the committer of a web edit), so no private
 * address reaches the history.
 */
import { execFileSync } from 'node:child_process';

/** The addresses a public commit may carry. */
const ALLOWED: readonly RegExp[] = [
  /^[0-9]+\+[A-Za-z0-9[\]-]+@users\.noreply\.github\.com$/,
  /^noreply@github\.com$/,
];

/** Whether `address` is one a public commit may carry. */
export const isAllowedAddress = (address: string): boolean =>
  ALLOWED.some((pattern) => pattern.test(address));

/** The noreply address of a GitHub account (its numeric id and login). */
export const noreplyAddress = (id: number, login: string): string =>
  `${String(id)}+${login}@users.noreply.github.com`;

/** One line of `git log --format=%H%x09%ae%x09%ce` is a commit and the two addresses. */
const LOG_FORMAT = '%H%x09%ae%x09%ce';

/**
 * The commits whose author or committer address is not allowed, as `<short sha> author` or `<short sha> committer`; the address
 * itself is not repeated.
 */
export const addressProblems = (log: string): string[] =>
  log
    .split(/\r?\n/)
    .filter((line) => line !== '')
    .flatMap((line) => {
      const [sha = '', author = '', committer = ''] = line.split('\t');
      return [
        ...(isAllowedAddress(author) ? [] : [`${sha.slice(0, 8)} author`]),
        ...(isAllowedAddress(committer) ? [] : [`${sha.slice(0, 8)} committer`]),
      ];
    });

/** The problems of the commits reachable from `revision` in the repository at `repoDir`. */
export const checkAuthors = (repoDir: string, revision = 'HEAD'): string[] =>
  addressProblems(
    execFileSync('git', ['log', `--format=${LOG_FORMAT}`, revision], {
      cwd: repoDir,
      encoding: 'utf8',
    }),
  );
