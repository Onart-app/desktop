import { z } from 'zod';

import { ProjectIdSchema, TimestampSchema, WorkspaceIdSchema } from './ids.ts';
import { PathPairSchema, WindowsAbsolutePathSchema } from './paths.ts';
import { WORKSPACE_ICONS } from './workspace-icons.ts';

// The icon list lives in its own file and is published with the rest of the workspace.
export { WORKSPACE_ICONS } from './workspace-icons.ts';

// The id of a workspace is declared with the other ids (`ids.ts`) and published with the rest of the workspace.
export { WorkspaceIdSchema } from './ids.ts';
export type { WorkspaceId } from './ids.ts';

/** The id of the workspace «Основний» that the first migration makes and every project that existed then belongs to. */
export const MAIN_WORKSPACE_ID = 'wsp_0000000000' as const satisfies z.infer<
  typeof WorkspaceIdSchema
>;

/** The longest workspace name; a name is trimmed and never empty (the SPA's fields use the same limit). */
export const WORKSPACE_NAME_MAX = 64;
const WorkspaceNameSchema = z.string().trim().min(1).max(WORKSPACE_NAME_MAX);

/**
 * What a workspace is: `normal` is the user's own group of projects; `anonymous` is the session that leaves no traces:
 * at most one, never shown to agents.
 */
export const WORKSPACE_KINDS = ['normal', 'anonymous'] as const;

/** The name of one of the project's own workspace icons. */
export const OwnWorkspaceIconSchema = z.enum(WORKSPACE_ICONS);
/** The name of one of the project's own workspace icons. */
export type OwnWorkspaceIcon = z.infer<typeof OwnWorkspaceIconSchema>;

/** What a Material Symbols icon of a workspace is stored as: `material:` and the icon's name. */
export const MATERIAL_ICON_PREFIX = 'material:';

/** The name of a Material Symbols icon: lower-case words, digits and underscores (`flight`, `10k`, `rocket_launch`). */
export const MaterialIconNameSchema = z.string().regex(/^[a-z0-9_]{1,64}$/);

/** A Material Symbols icon as a workspace stores it: `material:<name>`. */
export const MaterialIconRefSchema = z.templateLiteral([
  MATERIAL_ICON_PREFIX,
  MaterialIconNameSchema,
]);
/** A Material Symbols icon as a workspace stores it: `material:<name>`. */
export type MaterialIconRef = z.infer<typeof MaterialIconRefSchema>;

/**
 * The name of a workspace icon: one of the project's own (`WORKSPACE_ICONS`) or any Material Symbols icon (`material:<name>`,
 * 3.317). The stored value stays a string; the name is checked against Material's list where it is drawn, never where it is stored.
 */
export const WorkspaceIconSchema = z.union([OwnWorkspaceIconSchema, MaterialIconRefSchema]);
/** The name of a workspace icon. */
export type WorkspaceIcon = z.infer<typeof WorkspaceIconSchema>;

/** One icon of Material Symbols as the studio's list holds it: its name, the words it is found by and its categories (English, as Google writes them). */
export const MaterialIconSchema = z.strictObject({
  name: MaterialIconNameSchema,
  tags: z.array(z.string()),
  categories: z.array(z.string()),
});
/** One icon of Material Symbols as the studio's list holds it. */
export type MaterialIcon = z.infer<typeof MaterialIconSchema>;

/**
 * The colours a workspace icon may take: nine hues round the wheel, 35° to 50° apart so neighbours read apart on a 20 px icon, and `grey`; the
 * names only, the values live in the SPA's tokens (OKLCH at one lightness and chroma). The nine first names stay valid; `null` reads as `grey`.
 */
export const WORKSPACE_COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'cyan',
  'blue',
  'violet',
  'pink',
  'grey',
] as const;
/** The name of a workspace colour. */
export const WorkspaceColorSchema = z.enum(WORKSPACE_COLORS);
/** The name of a workspace colour. */
export type WorkspaceColor = z.infer<typeof WorkspaceColorSchema>;

/** A workspace: a group of projects above them. */
export const WorkspaceSchema = z.object({
  id: WorkspaceIdSchema,
  name: z.string().min(1),
  /** `anonymous` for the session's; absent for a client that is not the user's, to which every workspace is a normal one. */
  kind: z.enum(WORKSPACE_KINDS).optional(),
  /** The place in the user's own order: workspaces are listed from the highest `position` (shown first); a new one takes the lowest less 1, so it can be negative. */
  position: z.int(),
  createdAt: TimestampSchema,
  /** The icon the user chose; `null`: the default. The anonymous session's look cannot change. */
  icon: WorkspaceIconSchema.nullable().default(null),
  /** The colour the user chose; `null`: grey. */
  color: WorkspaceColorSchema.nullable().default(null),
  /**
   * The name of the workspace's default folder inside the gallery, made once from its name and kept when it is renamed;
   * `null` for the anonymous session, which has no place (and for a normal workspace until the start step gives it one).
   */
  folder: z.string().nullable().default(null),
  /** The folder the user set as the place of the workspace's new projects; `null`: the default `<gallery>\<folder>`. */
  storageRoot: PathPairSchema.nullable().default(null),
});
/** A workspace. */
export type Workspace = z.infer<typeof WorkspaceSchema>;

/** Input of `workspaces.add`: a new `normal` workspace, last in the order. */
export const WorkspaceAddInputSchema = z.strictObject({ name: WorkspaceNameSchema });
/** Input of `workspaces.add`. */
export type WorkspaceAddInput = z.infer<typeof WorkspaceAddInputSchema>;

/**
 * Input of `workspaces.order`: place a workspace at the start (`to: 'first'`) or the end (`'last'`) of the user's own order,
 * or right before / after another of his workspaces.
 */
export const WorkspaceOrderInputSchema = z.union([
  z.strictObject({ id: WorkspaceIdSchema, to: z.enum(['first', 'last']) }),
  z.strictObject({ id: WorkspaceIdSchema, before: WorkspaceIdSchema }),
  z.strictObject({ id: WorkspaceIdSchema, after: WorkspaceIdSchema }),
]);
/** Input of `workspaces.order`. */
export type WorkspaceOrderInput = z.infer<typeof WorkspaceOrderInputSchema>;

/** Input of `workspaces.rename`. */
export const WorkspaceRenameInputSchema = z.strictObject({
  id: WorkspaceIdSchema,
  name: WorkspaceNameSchema,
});
/** Input of `workspaces.rename`. */
export type WorkspaceRenameInput = z.infer<typeof WorkspaceRenameInputSchema>;

/**
 * Input of `workspaces.setLook`: a field left out stays as it is, `null` puts it back to the default; at least one
 * is given.
 */
export const WorkspaceSetLookInputSchema = z
  .strictObject({
    id: WorkspaceIdSchema,
    icon: WorkspaceIconSchema.nullable().optional(),
    color: WorkspaceColorSchema.nullable().optional(),
  })
  .refine((input) => input.icon !== undefined || input.color !== undefined, {
    message: 'Give an icon, a colour or both',
  });
/** Input of `workspaces.setLook`. */
export type WorkspaceSetLookInput = z.infer<typeof WorkspaceSetLookInputSchema>;

/**
 * Input of `workspaces.setStorage`: `root` is the folder where the workspace's new projects are made, `null` goes back to
 * the default `<gallery>\<folder>`. Existing projects stay where they are.
 */
export const WorkspaceSetStorageInputSchema = z.strictObject({
  id: WorkspaceIdSchema,
  root: WindowsAbsolutePathSchema.nullable(),
});
/** Input of `workspaces.setStorage`. */
export type WorkspaceSetStorageInput = z.infer<typeof WorkspaceSetStorageInputSchema>;

/** What a move into another workspace keeps of the deleted one's projects: each as it is, or all the frames in one project. */
export const WORKSPACE_MOVE_KEEPS = ['projects', 'one'] as const;

/**
 * What becomes of a workspace's content when it is deleted: `purge` deletes its projects, frames and trash for good;
 * `move` takes everything into the workspace `into`, either each project as it is (`keep: 'projects'`) or every frame in one
 * project named after the deleted workspace (`keep: 'one'`; `project` names the one an earlier, failed call made, so a second
 * call fills it instead of making another), and moves its trashed frames to `into`'s trash (`trash`) or deletes them for good.
 */
export const WorkspaceDeleteFateSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('purge') }),
  z
    .strictObject({
      kind: z.literal('move'),
      into: WorkspaceIdSchema,
      keep: z.enum(WORKSPACE_MOVE_KEEPS),
      trash: z.boolean(),
      project: ProjectIdSchema.optional(),
    })
    .refine((fate) => fate.project === undefined || fate.keep === 'one', {
      message: 'A project is named only when every frame goes into one project',
      path: ['project'],
    }),
]);
/** What becomes of a workspace's content when it is deleted. */
export type WorkspaceDeleteFate = z.infer<typeof WorkspaceDeleteFateSchema>;

/** Input of `workspaces.delete`: without a `fate` only an empty workspace goes. */
export const WorkspaceDeleteInputSchema = z.strictObject({
  id: WorkspaceIdSchema,
  fate: WorkspaceDeleteFateSchema.optional(),
});
/** Input of `workspaces.delete`. */
export type WorkspaceDeleteInput = z.infer<typeof WorkspaceDeleteInputSchema>;

/** How a workspace delete went: `empty` (no fate, nothing in it), `purge`, or a move keeping the `projects` or into `one`. */
export const WORKSPACE_DELETE_OUTCOMES = ['empty', 'purge', ...WORKSPACE_MOVE_KEEPS] as const;

/**
 * What `workspaces.delete` did: the workspace removed, which `fate` it met, how many live `projects`, active `frames` and
 * trashed frames (`trashed`) this call purged or moved (as they stood when it began), and for `one` the `project` the frames
 * went into (give it back as `fate.project` to finish a call that failed midway).
 */
export const WorkspaceDeletedSchema = z.object({
  id: WorkspaceIdSchema,
  fate: z.enum(WORKSPACE_DELETE_OUTCOMES),
  projects: z.int().nonnegative(),
  frames: z.int().nonnegative(),
  trashed: z.int().nonnegative(),
  project: ProjectIdSchema.optional(),
});
/** What `workspaces.delete` did. */
export type WorkspaceDeleted = z.infer<typeof WorkspaceDeletedSchema>;

/** Input of `workspaces.contents`. */
export const WorkspaceContentsInputSchema = z.strictObject({ id: WorkspaceIdSchema });
/** Input of `workspaces.contents`. */
export type WorkspaceContentsInput = z.infer<typeof WorkspaceContentsInputSchema>;

/** A project whose output root lies outside the gallery folder: a purge deletes the studio's files from that folder. */
export const WorkspaceOutsideProjectSchema = z.object({
  name: z.string(),
  outputRoot: PathPairSchema,
});
/** A project of a workspace rooted outside the gallery. */
export type WorkspaceOutsideProject = z.infer<typeof WorkspaceOutsideProjectSchema>;

/**
 * What a workspace holds (`workspaces.contents`), counted now: `projects` live projects, their active `frames`, the `trashed`
 * frames of its projects and of its tombstones, `refs` imported reference images a purge deletes with the projects (and with the projects in the trash),
 * `texts` the saved texts (prompts, negatives, styles) its projects own, `selections` its «добірки» (named selections of frames), `notes` the notes of its
 * board (the delete ends the last two with the workspace), of them `projectNotes` in the sections of its live projects (they move with
 * the projects) and `trashNotes` in the sections of its projects in the trash (they move with the trash), and `outside` the projects
 * rooted outside the gallery folder.
 */
export const WorkspaceContentsSchema = z.object({
  projects: z.int().nonnegative(),
  frames: z.int().nonnegative(),
  trashed: z.int().nonnegative(),
  refs: z.int().nonnegative(),
  texts: z.int().nonnegative(),
  selections: z.int().nonnegative(),
  notes: z.int().nonnegative(),
  projectNotes: z.int().nonnegative(),
  trashNotes: z.int().nonnegative(),
  outside: z.array(WorkspaceOutsideProjectSchema),
});
/** What a workspace holds. */
export type WorkspaceContents = z.infer<typeof WorkspaceContentsSchema>;

/** Input of `workspaces.moveProject`: the row moves; the files stay where they are. */
export const WorkspaceMoveProjectInputSchema = z.strictObject({
  projectId: ProjectIdSchema,
  workspaceId: WorkspaceIdSchema,
});
/** Input of `workspaces.moveProject`. */
export type WorkspaceMoveProjectInput = z.infer<typeof WorkspaceMoveProjectInputSchema>;

/** Why a workspace call refused: the typed `details.reason`. */
export const WORKSPACE_REFUSAL_REASONS = [
  'not-empty',
  'last',
  'name-taken',
  'anonymous',
  'busy',
  'root-missing',
  'not-in-target',
] as const;
/**
 * The `details` of a refused workspace call; `projects` names (by slug) the projects that keep a workspace from being deleted
 * (`not-empty`: they are in it; `busy`: a job waits or runs, or a frame they hold is read by one; `root-missing`: their folder is
 * not there, a disk unplugged, while their rows name files in it, so a delete into one project cannot move them), `trashed` counts the frames
 * of its deleted projects still in the trash, which keep it too. `project` is the project a failed delete into one
 * project made: the retry names it in `fate.project`; with `reason: 'not-in-target'` it is the project `fate.project` named that is
 * no live project of the target, so the retry must not name it again.
 */
export const WorkspaceRefusalSchema = z.object({
  reason: z.enum(WORKSPACE_REFUSAL_REASONS),
  projects: z.array(z.string()).optional(),
  trashed: z.int().nonnegative().optional(),
  project: ProjectIdSchema.optional(),
});
/** The `details` of a refused workspace call. */
export type WorkspaceRefusal = z.infer<typeof WorkspaceRefusalSchema>;

/** Data of `workspace.changed`: the workspace that was added, renamed, restyled or deleted (refetch `workspaces.list`). */
export const WorkspaceChangeSchema = z.object({ id: WorkspaceIdSchema });
/** Data of a `workspace.changed` event. */
export type WorkspaceChange = z.infer<typeof WorkspaceChangeSchema>;
