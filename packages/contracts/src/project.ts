import { z } from 'zod';

import {
  FrameIdSchema,
  ProjectIdSchema,
  SlugSchema,
  TimestampSchema,
  WorkspaceIdSchema,
} from './ids.ts';
import { ANONYMOUS_PROJECT_SLUG } from './anonymous.ts';
import { ModelIdSchema } from './manifest.ts';
import { PathPairSchema, WindowsAbsolutePathSchema } from './paths.ts';
import { AuthorSchema } from './request.ts';

/**
 * The slug (and folder) of the project a fresh studio starts with, which is named {@link DEFAULT_PROJECT_NAME}; `onart` works in it
 * unless told otherwise. It is deleted like any project, and a deleted one stays deleted.
 */
export const SANDBOX_SLUG = 'sandbox';

/**
 * The name of the project a workspace gets when it would hold none (a new workspace, the last project deleted or moved out): the
 * people read projects as «Колекції». The first free `name 2`, `name 3` … is used when another project has the name.
 */
export const DEFAULT_PROJECT_NAME = 'Колекція';

/** The slug of a project as it is stored and answered: a slug, or the anonymous session's own, which is no slug. */
const ProjectSlugSchema = z.union([SlugSchema, z.literal(ANONYMOUS_PROJECT_SLUG)]);

/** A project: where its frames go and its default model. */
export const ProjectSchema = z.object({
  id: ProjectIdSchema,
  slug: ProjectSlugSchema,
  name: z.string().min(1),
  /** The workspace the project belongs to. */
  workspaceId: WorkspaceIdSchema,
  outputRoot: PathPairSchema,
  defaultModel: ModelIdSchema.optional(),
  createdAt: TimestampSchema,
  /** When the project was pinned in the panel (absent = not pinned); the order of the pinned block. */
  pinnedAt: TimestampSchema.optional(),
});
/** A project. */
export type Project = z.infer<typeof ProjectSchema>;

/** A `projects.list` entry: the project with its last activity and its count of frames in the default view: every active frame, the disliked too. */
export const ProjectEntrySchema = ProjectSchema.extend({
  activeAt: TimestampSchema,
  frames: z.int().nonnegative(),
  /**
   * `true` when the project holds frames and its output folder was not found on disk when the list was made;
   * absent otherwise, also while the check had no answer yet. A hint for the panel, never a refusal.
   */
  folderMissing: z.literal(true).optional(),
});
/** A `projects.list` entry. */
export type ProjectEntry = z.infer<typeof ProjectEntrySchema>;

/**
 * Input of `projects.list`: `recheck` names a project whose output folder is asked about again, past the minutes the studio keeps
 * its answers for (the window sends the project it is opening). Absent: the answers kept so far stand.
 */
export const ProjectsListInputSchema = z.strictObject({ recheck: ProjectIdSchema.optional() });
/** Input of `projects.list`. */
export type ProjectsListInput = z.infer<typeof ProjectsListInputSchema>;

/**
 * What a project's delete for good takes, counted now (`projects.contents`): its active `frames`, the imported `refs` it owns and
 * the saved `texts` (prompts, negatives, styles) it owns. Frames already in the trash are not counted: they stay there.
 */
export const ProjectContentsSchema = z.object({
  frames: z.int().nonnegative(),
  refs: z.int().nonnegative(),
  texts: z.int().nonnegative(),
});
/** What a project's delete for good takes. */
export type ProjectContents = z.infer<typeof ProjectContentsSchema>;

/** Input of `projects.pin`: pin (`true`) or unpin (`false`) a project. */
export const ProjectPinInputSchema = z.strictObject({ id: ProjectIdSchema, pinned: z.boolean() });
/** Input of `projects.pin`. */
export type ProjectPinInput = z.infer<typeof ProjectPinInputSchema>;

/**
 * Input of `projects.order`: place a project at the start (`to: 'first'`) or the end
 * (`'last'`) of its section, or right before / after another project of the same workspace and section. `pinned` is the
 * section it ends in: `true` pins it (into «Закріплені»), `false` unpins it.
 */
export const ProjectOrderInputSchema = z.union([
  z.strictObject({
    id: ProjectIdSchema,
    pinned: z.boolean(),
    to: z.enum(['first', 'last']),
  }),
  z.strictObject({ id: ProjectIdSchema, pinned: z.boolean(), before: ProjectIdSchema }),
  z.strictObject({ id: ProjectIdSchema, pinned: z.boolean(), after: ProjectIdSchema }),
]);
/** Input of `projects.order`. */
export type ProjectOrderInput = z.infer<typeof ProjectOrderInputSchema>;

/** Input of `projects.add`: the root is a Windows path (the CLI translates WSL paths first). */
export const ProjectAddInputSchema = z.strictObject({
  slug: SlugSchema,
  name: z.string().min(1).optional(),
  /** Where the files go; absent, the studio makes `<place of the workspace>\<slug>` (the first free `-2`, `-3` …). */
  outputRoot: WindowsAbsolutePathSchema.optional(),
  defaultModel: ModelIdSchema.optional(),
  /** The workspace to add the project to; absent: the first normal workspace. */
  workspaceId: WorkspaceIdSchema.optional(),
});
/** Input of `projects.add`. */
export type ProjectAddInput = z.infer<typeof ProjectAddInputSchema>;

/** The longest project name; a name is trimmed and never empty (the SPA's fields use the same limit). */
export const PROJECT_NAME_MAX = 64;
const ProjectNameSchema = z.string().trim().min(1).max(PROJECT_NAME_MAX);

/** A text with its letter case folded (Ukrainian rules, so Cyrillic folds too): what names and a search compare by. */
export const foldText = (text: string): string => text.toLocaleLowerCase('uk');

/**
 * Whether two project or workspace names are the same to the panel, which shows names only: equal in any letter case
 * (Ukrainian rules, so Cyrillic folds too). Adding or renaming one refuses a name another has; `onart` finds one by it.
 */
export const sameName = (a: string, b: string): boolean => foldText(a) === foldText(b);

/** Input of `projects.rename`: the name only; the slug and the output folder stay. */
export const ProjectRenameInputSchema = z.strictObject({
  id: ProjectIdSchema,
  name: ProjectNameSchema,
});
/** Input of `projects.rename`. */
export type ProjectRenameInput = z.infer<typeof ProjectRenameInputSchema>;

/**
 * Input of `projects.delete`. Without `purge` the project goes to the trash: its active frames enter the trash,
 * the rest of it stays, and `projects.undelete` brings it back. `purge` deletes it and every file its rows name for good.
 * `ifEmpty` deletes for good only a project that holds nothing yet, no frame (active or trashed), no reference and no saved text: the undo
 * of an add, which must never take what the user put in since. `author` (default `user`) is who the frames' entry to the trash is
 * journaled for, as in `frames.trash`.
 */
export const ProjectDeleteInputSchema = z.strictObject({
  id: ProjectIdSchema,
  ifEmpty: z.literal(true).optional(),
  purge: z.literal(true).optional(),
  author: AuthorSchema.optional(),
});
/** Input of `projects.delete`. */
export type ProjectDeleteInput = z.infer<typeof ProjectDeleteInputSchema>;

/**
 * What `projects.delete` removed: the frames whose files went (active and trashed) and the assets; for a project sent to the
 * trash `frames` and `assets` are 0 and `trashed` names what the undo restores (`frames.restore`, at most
 * `MAX_FRAMES_PER_CALL` a call): the frames that entered the trash with it, a card by its main alone, which brings its versions back.
 * Also the `project.deleted` event's data.
 */
export const ProjectDeletedSchema = z.object({
  id: ProjectIdSchema,
  frames: z.int().nonnegative(),
  assets: z.int().nonnegative(),
  trashed: z.array(FrameIdSchema).optional(),
});
/** What `projects.delete` removed. */
export type ProjectDeleted = z.infer<typeof ProjectDeletedSchema>;

/** Input of `projects.undelete`: a project that `projects.delete` sent to the trash. */
export const ProjectUndeleteInputSchema = z.strictObject({ id: ProjectIdSchema });
/** Input of `projects.undelete`. */
export type ProjectUndeleteInput = z.infer<typeof ProjectUndeleteInputSchema>;

/**
 * Input of `projects.relocate`: the project and the folder (a Windows path) that now holds its files. `undo` (the SPA's
 * «Скасувати» of the done toast) takes the folder the project had just before the last change back without the files
 * check, which the old folder no longer passes; the studio honours it only when `outputRoot` is the folder that last
 * change left and the project is still where it put it, else the call is an ordinary one.
 */
export const ProjectRelocateInputSchema = z.strictObject({
  id: ProjectIdSchema,
  outputRoot: WindowsAbsolutePathSchema,
  undo: z.boolean().optional(),
});
/** Input of `projects.relocate`. */
export type ProjectRelocateInput = z.infer<typeof ProjectRelocateInputSchema>;

/**
 * What `projects.relocate` did: the project with its new root, how many of its frames lay under the old root (`frames`,
 * its legacy `_trash` included), how many of those images exist at the new place (`found`), how many sidecar files were
 * rewritten and which could not be (`failedSidecars`: a rerun with the same root finishes them).
 */
export const ProjectRelocatedSchema = z.object({
  project: ProjectSchema,
  frames: z.int().nonnegative(),
  found: z.int().nonnegative(),
  sidecars: z.int().nonnegative(),
  failedSidecars: z.array(z.string()),
});
/** What `projects.relocate` did. */
export type ProjectRelocated = z.infer<typeof ProjectRelocatedSchema>;

/** Why `projects.rename` / `projects.delete` refused: the typed `details.reason`. */
export const PROJECT_REFUSAL_REASONS = [
  'busy',
  'name-taken',
  'not-empty',
  'unreachable',
  'unreadable',
  'unsettled',
] as const;
/**
 * The `details` of a refused `projects.rename` / `projects.delete`. With `unreachable` (a delete for good whose frames lie on a drive
 * that is not there) `ids` are those frames: `frames.purge { ids, forget: true }` forgets their rows, and the delete can be retried. With
 * `unsettled` (frames whose move waits to be put back on a drive that is there) `ids` are those frames, and nothing forgets them: the next
 * start settles the move. With `unreadable` (a drive that did not answer) `ids` are the frames on it, and nothing forgets them either.
 */
export const ProjectRefusalSchema = z.object({
  reason: z.enum(PROJECT_REFUSAL_REASONS),
  ids: z.array(FrameIdSchema).optional(),
});
/** The `details` of a refused `projects.rename` / `projects.delete`. */
export type ProjectRefusal = z.infer<typeof ProjectRefusalSchema>;
