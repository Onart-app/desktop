import type { Project, ProjectId } from '@onart/contracts';

/** What the panel's order reads of a project. */
type Orderable = Pick<Project, 'id' | 'pinnedAt'>;

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The panel's order: the pinned projects first, then the rest, each block by the user's own
 * place (`positions`, higher first; a project without one goes last), ties by id. A pinned project is never in the second
 * block. Positions run per workspace, so the sort of several workspaces together keeps each one's own order. Pure; the
 * input is not changed.
 */
export const orderProjects = <T extends Orderable>(
  entries: readonly T[],
  positions: ReadonlyMap<ProjectId, number>,
): T[] =>
  entries.toSorted(
    (a, b) =>
      Number(b.pinnedAt !== undefined) - Number(a.pinnedAt !== undefined) ||
      (positions.get(b.id) ?? Number.NEGATIVE_INFINITY) -
        (positions.get(a.id) ?? Number.NEGATIVE_INFINITY) ||
      byText(a.id, b.id),
  );
