import { AppError, sameFolder, workspacePlace } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';
import {
  foldersMeet,
  isWithinFolder,
  makeGalleryRebase,
  rebaseSidecarText,
  sidecarTextWithFiles,
} from '../domain/gallery-paths.ts';
import { overlapRefusal, refusedFolder } from '../domain/output-root-policy.ts';
import { requireProject } from './require-project.ts';

import type { EventBus } from '../../events/index.ts';
import type { GalleryRebase } from '../domain/gallery-paths.ts';
import type { OutputRootJudge } from '../domain/output-root-policy.ts';
import type { FramePaths, GalleryStore, ProjectRepository, SidecarFiles } from './ports.ts';
import type { WorkspaceRepository } from './ports.ts';
import type { Project, ProjectId, ProjectRelocated, ProjectRelocateInput } from '@onart/contracts';

/** What `makeRelocateProject` needs. */
export interface RelocateProjectDeps {
  readonly projects: ProjectRepository;
  /** Tells the anonymous session's project, which keeps its folder; the places of the others are not to be swallowed by a new root. */
  readonly workspaces: Pick<WorkspaceRepository, 'findById' | 'list'>;
  /** The gallery folder in force, read at each call: the default places lie in it. */
  readonly gallery: () => string;
  /** The rewrite of every stored path and the project's frame files. */
  readonly store: GalleryStore;
  /** Reads and writes the sidecar files. */
  readonly files: SidecarFiles;
  /** Whether a file is there; synchronous, for the path mapping runs inside one transaction. */
  readonly exists: (path: string) => boolean;
  /** Gets `project.updated` once the root changed. */
  readonly bus: EventBus;
  /** A job of the project is queued, waiting for the GPU, starting or running. */
  readonly busy: (projectId: ProjectId) => boolean;
  /** Judges the new folder like an output root: why it is refused, or undefined. */
  readonly judge: OutputRootJudge;
  /** The gallery's shared trash `<gallery>\_trash`, read at each call; no project root may meet it. */
  readonly trash: () => string;
  /**
   * Runs `work` under the project's import lock, then the frame actions' lock (core.md's order), so no import or frame action
   * writes the old root between the checks and the sidecars.
   */
  readonly locked: <T>(projectId: ProjectId, work: () => Promise<T>) => Promise<T>;
  /** Hears a sidecar that could not be rewritten (logging). */
  readonly warn?: ((message: string, details: Record<string, unknown>) => void) | undefined;
}

/** Answers `projects.relocate`. */
export type RelocateProject = (input: ProjectRelocateInput) => Promise<ProjectRelocated>;

/** A path in comparable form, the key of a sidecar's row. */
const keyOf = (path: string): string => path.replaceAll('/', '\\').toLowerCase();

/**
 * Refuses a root that meets another live project's root or the gallery's trash: `rebaseAll` rewrites every row under the
 * old root, so only this project's may lie there.
 * @throws {AppError} `INVALID_INPUT` (`details.reason: 'overlap'`)
 */
const refuseOverlap = (
  { projects, trash }: Pick<RelocateProjectDeps, 'projects' | 'trash'>,
  project: Project,
  roots: readonly string[],
): void => {
  const owners = [
    ...projects
      .list()
      .filter((other) => other.id !== project.id)
      .map((other) => other.outputRoot.win),
    trash(),
  ];
  for (const root of roots) {
    const owner = owners.find((one) => foldersMeet(root, one));
    if (owner !== undefined) {
      throw overlapRefusal(root, owner, 'outputRoot');
    }
  }
};

/**
 * Refuses a new root that equals or holds a workspace's place, the default or the user's own: the place would lie in a project's
 * root, which `workspaces.setStorage` refuses too. A root inside a place is where projects live and passes.
 * @throws {AppError} `INVALID_INPUT` (`details.reason: 'overlap'`)
 */
const refusePlaceHeld = (
  { workspaces, gallery }: Pick<RelocateProjectDeps, 'workspaces' | 'gallery'>,
  newRoot: string,
): void => {
  for (const workspace of workspaces.list()) {
    const place = workspacePlace(workspace, gallery());
    if (place !== null && isWithinFolder(place, newRoot)) {
      throw overlapRefusal(newRoot, place, 'outputRoot');
    }
  }
};

/**
 * Rewrites each sidecar that exists through `rewriteText` (its text and path in, the new text out) and writes only the ones that
 * changed. A sidecar that cannot be read or written does not stop the rest: its path is returned in `failed`.
 */
const rewriteSidecars = async (
  { files, exists }: Pick<RelocateProjectDeps, 'files' | 'exists'>,
  paths: readonly string[],
  rewriteText: (text: string, path: string) => string,
): Promise<{ count: number; failed: string[] }> => {
  let count = 0;
  const failed: string[] = [];
  for (const path of paths) {
    if (!exists(path)) continue;
    try {
      const text = await files.readText(path);
      if (text === undefined) {
        // it is there but would not read (held open, locked): the next start tries it again
        failed.push(path);
        continue;
      }
      const moved = rewriteText(text, path);
      if (moved !== text) {
        await files.writeText(path, moved);
        count += 1;
      }
    } catch {
      failed.push(path);
    }
  }
  return { count, failed };
};

/** The sidecar pass of a call with the current root: every sidecar's `files` set from its row. */
const sidecarsFromRows = (
  deps: Pick<RelocateProjectDeps, 'files' | 'exists'>,
  rows: readonly FramePaths[],
) => {
  const byPath = new Map(rows.map((row) => [keyOf(row.sidecar), row]));
  return rewriteSidecars(
    deps,
    rows.map((row) => row.sidecar),
    (text, path) => {
      const row = byPath.get(keyOf(path));
      return row === undefined ? text : sidecarTextWithFiles(text, row);
    },
  );
};

/** The project to relocate. @throws {AppError} \`NOT_FOUND\`; \`CONFLICT\` (\`anonymous\`, \`busy\`). */
const requireRelocatable = (deps: RelocateProjectDeps, id: ProjectId): Project => {
  const project = requireProject(deps.projects, id);
  if (deps.workspaces.findById(project.workspaceId)?.kind === 'anonymous') {
    throw conflictRefusal('anonymous', "The anonymous session's folder cannot be changed");
  }
  if (deps.busy(project.id)) {
    throw conflictRefusal('busy', `A job of "${project.name}" is waiting or running`);
  }
  return project;
};

/** What is checked of a new root before anything is read from the disk. @throws {AppError} \`INVALID_INPUT\` (the judge's reason, \`overlap\`). */
const refuseFolder = (deps: RelocateProjectDeps, project: Project, newRoot: string): void => {
  const refusal = deps.judge(newRoot);
  if (refusal !== undefined) {
    throw refusedFolder(refusal, 'outputRoot');
  }
  refuseOverlap(deps, project, [newRoot, project.outputRoot.win]);
  refusePlaceHeld(deps, newRoot);
};

/** The rewrite of a call whose root changed: the rows in one transaction, then the sidecars under the new root. */
const moveRoot = (deps: RelocateProjectDeps, rebase: GalleryRebase, newRoot: string) =>
  rewriteSidecars(
    deps,
    deps.store.rebaseAll(rebase).sidecars.filter((path) => isWithinFolder(path, newRoot)),
    (text) => rebaseSidecarText(text, rebase),
  );

/** What an `undo` call may take back: the folder a project's last change left and the one it put it in. */
interface LastChange {
  readonly from: string;
  readonly to: string;
}

/** Whether the call takes `last` back: it asked for `undo`, names the folder `last` left and the project still stands in `last.to`. */
const takesBack = (
  last: LastChange | undefined,
  input: ProjectRelocateInput,
  oldRoot: string,
): boolean =>
  input.undo === true &&
  last !== undefined &&
  sameFolder(last.from, input.outputRoot) &&
  sameFolder(last.to, oldRoot);

/** Logs the sidecars a call could not rewrite, when there are any. */
const warnFailed = (
  { warn }: Pick<RelocateProjectDeps, 'warn'>,
  project: ProjectId,
  failed: readonly string[],
): void => {
  if (failed.length > 0) {
    warn?.('sidecar files could not be rewritten after a project folder change', {
      project,
      files: failed,
    });
  }
};

/** Keeps `change` as the project's last one, or forgets it (`undefined`: it was taken back). */
const remember = (
  last: Map<ProjectId, LastChange>,
  id: ProjectId,
  change: LastChange | undefined,
): void => {
  if (change === undefined) {
    last.delete(id);
  } else {
    last.set(id, change);
  }
};

/** The refusal of a folder that holds none of the `frames` the project has under its old root. */
const noFilesRefusal = (project: Project, frames: number, newRoot: string): AppError =>
  new AppError(
    'INVALID_INPUT',
    `None of the ${String(frames)} frames of "${project.name}" is in ${newRoot}`,
    { details: { key: 'outputRoot', reason: 'no-files', frames } },
  );

/**
 * Builds the `projects.relocate` use case: the user names the folder that now holds a project's files
 * and the rows and sidecars follow; nothing moves on disk. Under `locked` it checks, in order: the project exists and is
 * not the session's (`CONFLICT` `anonymous`), no job of it waits or runs (`busy`), the new root passes the judge and
 * neither it nor the old root meets another live project's root or the gallery's trash, and the new root holds no workspace's place (`overlap`), and, when some of the
 * project's frames lie under the old root, at least one of those images exists at its new place (`no-files`). The gallery
 * move's `moving` is the router's guard around the call. Then `rebaseAll` moves every stored path under the old root in one
 * transaction — found or not: the user states where the project is — and the sidecars it lists under the new root are
 * rewritten; a sidecar that fails is counted and logged, the row is the truth. A call with the current root passes no
 * check and rewrites nothing but the sidecars, each one's `files` set from its row, so a run that left some
 * can be finished. `project.updated` goes out after the rows moved. Each project's last change is remembered in memory: an
 * `undo` call naming the folder that change left, while the project is still where it put it, skips the `no-files` check
 * (the folder the user moved away from no longer holds the files), so the toast's «Скасувати» always works.
 * @throws {AppError} `NOT_FOUND`, `CONFLICT` (`anonymous`, `busy`), `INVALID_INPUT` (the judge's reason, `overlap`,
 * `no-files` with `details.frames`), `INTERNAL` when the rows cannot be rewritten (nothing changed).
 */
export const makeRelocateProject = (deps: RelocateProjectDeps): RelocateProject => {
  const { projects, store, files, exists, bus } = deps;
  /** The last change of each project (memory only, one pair per project): what an `undo` call may take back. */
  const last = new Map<ProjectId, LastChange>();
  return (input) =>
    deps.locked(input.id, async () => {
      const project = requireRelocatable(deps, input.id);
      const [oldRoot, newRoot] = [project.outputRoot.win, input.outputRoot];
      const same = sameFolder(oldRoot, newRoot);
      if (!same) {
        refuseFolder(deps, project, newRoot);
      }
      const rows = store.framePaths(project.id);
      const rebase = makeGalleryRebase(oldRoot, newRoot);
      const under = rows.filter((row) => isWithinFolder(row.image, oldRoot));
      const found = under.filter((row) => exists(rebase(row.image) ?? row.image)).length;
      const undoes = takesBack(last.get(project.id), input, oldRoot);
      if (!same && !undoes && under.length > 0 && found === 0) {
        throw noFilesRefusal(project, under.length, newRoot);
      }
      const done = same
        ? await sidecarsFromRows({ files, exists }, rows)
        : await moveRoot(deps, rebase, newRoot);
      warnFailed(deps, project.id, done.failed);
      const next = same ? project : (projects.findById(project.id) ?? project);
      if (!same) {
        remember(last, project.id, undoes ? undefined : { from: oldRoot, to: newRoot });
        bus.publish({ type: 'project.updated', data: next });
      }
      return {
        project: next,
        frames: under.length,
        found,
        sidecars: done.count,
        failedSidecars: done.failed,
      };
    });
};
