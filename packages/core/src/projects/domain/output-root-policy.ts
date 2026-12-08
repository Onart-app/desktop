import { AppError } from '@onart/contracts';

import type { PathRefusalKind, PathRefusalWhat } from '@onart/contracts';

/** A folder no output root may lie in, with what it is in the refusal's words. */
interface ForbiddenFolder {
  /** A Windows absolute path. */
  readonly path: string;
  /** e.g. `a model folder`, `the engine's folder`. */
  readonly what: string;
  /** The same in the typed refusal (`details.what`); a folder without one is refused as `inside` with no `what`. */
  readonly kind?: PathRefusalWhat | undefined;
}

/** What `makeOutputRootPolicy` forbids. */
export interface OutputRootRules {
  readonly folders: readonly ForbiddenFolder[];
  /** Drive letters (`C:`) nothing of ours goes on. */
  readonly drives: readonly string[];
  /** What is being judged, in the refusal's words; `the output root` when absent. */
  readonly subject?: string;
  /** What follows a folder refusal; `frames must not go there` when absent. */
  readonly tail?: string;
}

/** Judges a project's output root: the reason it is refused, or undefined when it is fine. */
export type OutputRootPolicy = (root: string) => string | undefined;

/** A refused folder: one English line and the typed reason the SPA words itself. */
export interface FolderRefusal extends PathRefusalKind {
  readonly message: string;
  /** The folder the refused one lies in or holds (`inside`, `holds`), so a window can name it; absent when the rule names none. */
  readonly at?: string | undefined;
}

/** Like {@link OutputRootPolicy}, with the typed reason beside the message. */
export type OutputRootJudge = (root: string) => FolderRefusal | undefined;

/** A path in comparable form: backslashes, no trailing separator, lower case (Windows). */
const normal = (path: string): string =>
  path.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase();

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const isInside = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(`${folder}\\`);

/**
 * Builds the output-root judge: a root may not lie in a model folder, the
 * engine's folder, a studio service folder (`data\logs`, `data\run`, …) or on a forbidden
 * drive, because the studio writes frames, `.onart\refs` and `_trash` there and must never put
 * files among the models or the engine's own. Paths compare case-insensitively. A refusal
 * says `system-drive`, or `inside` the folder's `kind`.
 */
export const makeOutputRootJudge =
  ({
    folders,
    drives,
    subject = 'the output root',
    tail = 'frames must not go there',
  }: OutputRootRules): OutputRootJudge =>
  (root) => {
    const path = normal(root);
    const drive = drives.find((letter) => isInside(path, letter.toLowerCase()));
    if (drive !== undefined) {
      return {
        message: `${capital(subject)} ${root} is on drive ${drive.toUpperCase()}, where nothing of the studio goes`,
        reason: 'system-drive',
      };
    }
    const folder = folders.find((candidate) => isInside(path, normal(candidate.path)));
    return folder === undefined
      ? undefined
      : {
          message: `${capital(subject)} ${root} lies in ${folder.what} (${folder.path}); ${tail}`,
          reason: 'inside',
          what: folder.kind,
          at: folder.path,
        };
  };

/** The output-root policy: {@link makeOutputRootJudge} reduced to the English line. */
export const makeOutputRootPolicy = (rules: OutputRootRules): OutputRootPolicy => {
  const judge = makeOutputRootJudge(rules);
  return (root) => judge(root)?.message;
};

/** The refusal of a folder that equals, holds or lies in a folder another project or the studio owns (`details.reason: 'overlap'`). */
export const overlapRefusal = (path: string, owner: string, key: string): AppError =>
  new AppError(
    'INVALID_INPUT',
    `${path} overlaps ${owner}, which another project or the studio owns`,
    {
      details: { key, reason: 'overlap', path: owner },
    },
  );

/**
 * The `INVALID_INPUT` of a refused folder: its English line and the typed `details` (`key` names the input field,
 * `reason` and `what` as the judge gave them) the SPA words.
 */
export const refusedFolder = ({ message, reason, what }: FolderRefusal, key: string): AppError =>
  new AppError('INVALID_INPUT', message, {
    details: { key, reason, ...(what === undefined ? {} : { what }) },
  });
