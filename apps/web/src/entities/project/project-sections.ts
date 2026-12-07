import type { ProjectEntry, ProjectId } from '@onart/contracts';

/** How many «Колекції» rows are drawn at first and added each time the scroller nears its end. */
export const RECENT_PAGE = 50;

/** The panel's two sections of `projects.list` (already in the panel's order). */
export interface ProjectSections {
  /** The pinned projects, in pin order: all of them are drawn. */
  pinned: ProjectEntry[];
  /** The rest by activity, cut to the window `shown`. */
  recent: ProjectEntry[];
  /** How many recent projects there are in all (drawn or not). */
  recentTotal: number;
  /** More recent projects than the window draws. */
  more: boolean;
}

/**
 * Splits the list in the panel's order into «Закріплені» and «Колекції»; `recent` is cut to the first `shown` rows
 * (a pinned project is never repeated in it).
 */
export function projectSections(entries: readonly ProjectEntry[], shown: number): ProjectSections {
  const pinned = entries.filter((entry) => entry.pinnedAt !== undefined);
  const rest = entries.filter((entry) => entry.pinnedAt === undefined);
  return {
    pinned,
    recent: rest.slice(0, shown),
    recentTotal: rest.length,
    more: rest.length > shown,
  };
}

/**
 * Which section labels show: only over rows, and only once a project is pinned (a list with no pins is just the projects). While a
 * project is dragged (`dragging`) both show, over rows or not: each is a place to drop it.
 */
export function sectionLabels(
  sections: Pick<ProjectSections, 'pinned' | 'recentTotal'>,
  dragging = false,
): {
  pinned: boolean;
  recent: boolean;
} {
  const pins = sections.pinned.length > 0;
  return dragging
    ? { pinned: true, recent: true }
    : { pinned: pins, recent: pins && sections.recentTotal > 0 };
}

/**
 * Whether the window should grow: less than one screen is left below the view (`scrollTop + 2 × clientHeight ≥
 * scrollHeight`, the gallery's rule). A scroller with no height (the collapsed panel's `v-show`, the closed phone
 * drawer's `display: none`, happy-dom) never grows, or a hidden panel would draw every row.
 */
export function needsMore(scrollTop: number, clientHeight: number, scrollHeight: number): boolean {
  return clientHeight > 0 && scrollTop + 2 * clientHeight >= scrollHeight;
}

/**
 * `fresh` in the order `ids` had (the order frozen while frames are carried): the entries that are gone are dropped, the
 * new ones follow in their own order. Every entry is the fresh one (a rename or a count still shows).
 */
export function inOrderOf(
  fresh: readonly ProjectEntry[],
  ids: readonly ProjectId[],
): ProjectEntry[] {
  const byId = new Map(fresh.map((entry) => [entry.id, entry]));
  const kept = ids.flatMap((id) => byId.get(id) ?? []);
  const known = new Set(ids);
  return [...kept, ...fresh.filter((entry) => !known.has(entry.id))];
}
