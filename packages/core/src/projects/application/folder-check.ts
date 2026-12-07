import { mapLimit } from '../../hub/index.ts';
import { anonymousWorkspaceIds } from '../domain/workspace.ts';

import type { Clock, Timers } from '../../system/index.ts';
import type { ProjectActivity, WorkspaceRepository } from './ports.ts';
import type { Project } from '@onart/contracts';

/**
 * Whether a folder is there: `true` for a directory, `false` when the path is definitely not one (nothing there, or a file).
 * Rejects when the disk gave no answer (a permission, a dead share): that is «unknown», never «gone».
 */
export type FolderProbe = (path: string) => Promise<boolean>;

/** How long a root's answer is trusted before the disk is asked again, found or missing: a root rarely changes, and a stat can wake a sleeping drive. */
export const FOLDER_CHECK_TTL_MS = 5 * 60_000;
/** The longest `projects.list` waits for the disks: a root that has not answered by then is unknown for this list and settles in the cache later. */
export const FOLDER_WAIT_MS = 250;

/** The most probes at once: a stat of a dead share holds one of Node's four file workers for about 20 s, and the studio's other file work needs them. */
export const FOLDER_PROBES_AT_ONCE = 2;

/** What `makeFolderCheck` needs. */
export interface FolderCheckDeps {
  probe: FolderProbe;
  clock: Clock;
  /** Cuts the wait for a slow disk at `FOLDER_WAIT_MS`. */
  timers: Timers;
}

/**
 * The roots among `roots` that are known to be gone. `again` asks the disk about the named roots whatever the cache holds
 * (a generate, a project being opened); the cache then keeps every other answer, where a plain call keeps only the roots it names.
 */
export type FolderCheck = (
  roots: readonly string[],
  options?: { readonly again?: boolean },
) => Promise<ReadonlySet<string>>;

/**
 * Builds the check `projects.list` uses to mark a project whose folder is gone. One probe per distinct root,
 * `FOLDER_PROBES_AT_ONCE` at a time; an answer is kept for `FOLDER_CHECK_TTL_MS`, so a drive is asked about once per window however
 * often the list is read, and one probe is shared by lists that overlap. The list never waits longer than `FOLDER_WAIT_MS`: a root
 * still unanswered stands as it was last known (no mark if never answered) and its answer lands in the cache for the next list.
 * A plain call keeps only the roots it names (the projects that exist), so the cache is bounded by their number; a call with
 * `again` asks about its roots at once and leaves the other answers alone.
 */
export const makeFolderCheck = ({ probe, clock, timers }: FolderCheckDeps): FolderCheck => {
  const known = new Map<string, { present: boolean; at: number }>();
  const asking = new Map<string, Promise<void>>();
  const fresh = (root: string, now: number): boolean => {
    const entry = known.get(root);
    return entry !== undefined && now - entry.at < FOLDER_CHECK_TTL_MS;
  };
  const ask = (root: string): Promise<void> => {
    const running = asking.get(root);
    if (running !== undefined) {
      return running;
    }
    const started = probe(root)
      // no answer from the disk: unknown, so no mark, and kept like a found folder so a dead share is not asked again per list
      .catch(() => true)
      .then((present) => {
        known.set(root, { present, at: clock.now().getTime() });
      })
      .finally(() => {
        asking.delete(root);
      });
    asking.set(root, started);
    return started;
  };
  return async (roots, { again = false } = {}) => {
    const wanted = new Set(roots);
    for (const root of again ? [] : known.keys()) {
      if (!wanted.has(root)) {
        known.delete(root);
      }
    }
    const now = clock.now().getTime();
    const waiting = [...wanted].filter((root) => again || !fresh(root, now));
    if (waiting.length > 0) {
      let cancel = (): void => undefined;
      const late = new Promise<void>((resolve) => {
        cancel = timers.after(FOLDER_WAIT_MS, resolve);
      });
      await Promise.race([mapLimit(waiting, FOLDER_PROBES_AT_ONCE, ask), late]);
      cancel();
    }
    return new Set(roots.filter((root) => known.get(root)?.present === false));
  };
};

/**
 * Whether a project's output folder is worth asking the disk about: it holds frames (a project with none has no folder yet, the
 * first file makes it) and is not the anonymous session's (its pictures are sealed containers, not files in a folder).
 */
export const isFolderChecked = (frames: number, anonymous: boolean): boolean =>
  frames > 0 && !anonymous;

/** Answers whether a project's folder is gone, asked of the disk now. */
export type FolderGone = (project: Project) => Promise<boolean>;

/** What `makeFolderGone` needs. */
export interface FolderGoneDeps {
  folders: FolderCheck;
  activity: Pick<ProjectActivity, 'activeFrames'>;
  workspaces: Pick<WorkspaceRepository, 'list'>;
}

/**
 * Builds the question a generate asks before it writes into a project's folder: the disk is asked again, past what `projects.list` has
 * kept, so a folder that went since the list was made is not made anew beside the frames it held. `false` when the project is not
 * checked (`isFolderChecked`) or the disk gave no answer in time (unknown is never «gone»).
 */
export const makeFolderGone =
  ({ folders, activity, workspaces }: FolderGoneDeps): FolderGone =>
  async (project) => {
    const anonymous = anonymousWorkspaceIds(workspaces.list()).has(project.workspaceId);
    if (!isFolderChecked(activity.activeFrames(project.id), anonymous)) {
      return false;
    }
    const root = project.outputRoot.win;
    return (await folders([root], { again: true })).has(root);
  };
