import { AppError, pathPairFromWindows, SANDBOX_SLUG } from '@onart/contracts';

import type { Project, ProjectId, WorkspaceId } from '@onart/contracts';

/** The slug of the project that exists from the first start: contracts' one copy, for core's modules. */
export { SANDBOX_SLUG };

/** The folder of the data dir that holds the projects' own folders by default: `<dataDir>/projects/<slug>`. */
export const GALLERY_FOLDER = 'projects';

/**
 * The folder of the data dir that holds the anonymous session's own folder `S`: `<dataDir>/anonymous/<workspaceId>` (plan
 * 6.11). A service folder: no project root may lie in it, and the purge removes only what lies under it.
 */
export const ANONYMOUS_FOLDER = 'anonymous';

/**
 * The folder of trashed frames: `<gallery>/_trash` for every normal workspace, `S/_trash` for the
 * anonymous session; before 3.85 every project root had its own (`<root>/_trash`, moved once at start).
 */
export const TRASH_FOLDER = '_trash';

/**
 * The folder of a project root that holds its imported refs and inits: `<root>\.onart\refs\<sha256>.<ext>` (out of
 * the root, where the frames are).
 */
export const REFS_FOLDER = '.onart\\refs';

/**
 * The slug a deleted project's row keeps while its trashed frames wait (a tombstone): `~deleted-<id>`, which no
 * `onart` command can name (a slug is lowercase letters, digits and dashes), so the user's slug is free again.
 */
export const tombstoneSlug = (id: ProjectId): string => `~deleted-${id}`;

/** What a new project is made of; `outputRoot` is a Windows absolute path. */
export interface NewProject {
  id: ProjectId;
  slug: string;
  /** Defaults to the slug. */
  name?: string | undefined;
  /** The workspace the project joins: the caller settles it (the first normal one when the user names none). */
  workspaceId: WorkspaceId;
  outputRoot: string;
  defaultModel?: string | undefined;
  createdAt: string;
}

/**
 * A project from its parts: the name defaults to the slug and the output root becomes its
 * `{ win, wsl }` pair through the contracts path helper.
 * @throws {AppError} `INVALID_INPUT` when `outputRoot` is not a Windows absolute path.
 */
export const buildProject = (parts: NewProject): Project => {
  let outputRoot: Project['outputRoot'];
  try {
    outputRoot = pathPairFromWindows(parts.outputRoot);
  } catch (error) {
    throw new AppError('INVALID_INPUT', `The output root must be a Windows absolute path`, {
      details: { outputRoot: parts.outputRoot },
      cause: error,
    });
  }
  const project: Project = {
    id: parts.id,
    slug: parts.slug,
    name: parts.name ?? parts.slug,
    workspaceId: parts.workspaceId,
    outputRoot,
    createdAt: parts.createdAt,
  };
  return parts.defaultModel === undefined
    ? project
    : { ...project, defaultModel: parts.defaultModel };
};
