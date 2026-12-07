import type { ProjectId } from '@onart/contracts';

/**
 * Serializes imports studio-wide, so the dedupe by bytes and the free-name search are exact:
 * two imports never interleave. `projects.delete` takes the same lock (or asks `busy`), so a
 * project is never deleted under an import that is writing into it.
 */
export interface ImportLock {
  /** Runs `work` after every earlier `run` has ended (whatever its outcome); `projectId` marks the project busy meanwhile. */
  run<T>(projectId: ProjectId, work: () => Promise<T>): Promise<T>;
  /** True while an import into the project waits for its turn or runs. */
  busy(projectId: ProjectId): boolean;
}

/** Builds an `ImportLock`: one queue for the whole studio. */
export const makeImportLock = (): ImportLock => {
  let tail: Promise<unknown> = Promise.resolve();
  const open = new Map<ProjectId, number>();
  const change = (projectId: ProjectId, by: 1 | -1): void => {
    const next = (open.get(projectId) ?? 0) + by;
    if (next <= 0) {
      open.delete(projectId);
    } else {
      open.set(projectId, next);
    }
  };
  return {
    run: (projectId, work) => {
      change(projectId, 1);
      const result = tail.then(work, work);
      // The queue goes on whatever `work` did; the caller still sees its outcome through `result`.
      tail = result.then(
        () => undefined,
        () => undefined,
      );
      return result.finally(() => {
        change(projectId, -1);
      });
    },
    busy: (projectId) => open.has(projectId),
  };
};
