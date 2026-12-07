import type { MenuEntry } from '../shared/ui/index.ts';

/** The entries of a menu with each folder's rows laid out right after the folder's own row, so a test reads every row of the menu in one list. */
export function flatMenu(entries: readonly MenuEntry[]): MenuEntry[] {
  return entries.flatMap((entry): MenuEntry[] =>
    typeof entry !== 'string' && 'children' in entry
      ? [entry, ...flatMenu(entry.children)]
      : [entry],
  );
}

/** The labels of a menu in one list: a divider is `---`, a folder's rows follow its label. */
export function menuLabels(entries: readonly MenuEntry[]): string[] {
  return flatMenu(entries).map((entry) =>
    typeof entry === 'string' ? '---' : 'label' in entry ? entry.label : '',
  );
}
