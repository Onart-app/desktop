import { w } from '../../i18n/index.ts';
import { computed } from 'vue';

import type { CatalogField, HubListState, ProviderCount } from '../../lib/index.ts';
import type { CatalogRow } from '../c-catalog-rows/catalog-row.ts';
import type { MenuEntry } from '../c-menu/menu-model.ts';
import type { IconName } from '../icons/registry.ts';
import type { Facet } from '@onart/contracts';
import type { Ref } from 'vue';

/** One sort of a catalog: what `update:sort` says, its word in the head's sort menu, its icon on the head's button and in its row. */
export interface SortOption {
  value: string;
  label: string;
  icon?: IconName | undefined;
}

/**
 * The icon of each sort a catalog offers, one per sort in all three catalogs: none is shared with an action
 * (`download` is the card's button) and none looks like `prompt-correct` (✦). The sorts of «Асистент», «LoRA» and «Моделі зображень» are drawn from these
 * values: `liked` is the sorts' word of `likes`, the one heart.
 */
export const SORT_ICONS = {
  recommended: 'recommended',
  popular: 'popular',
  liked: 'likes',
  new: 'recent',
  updated: 'updated',
} as const satisfies Record<string, IconName>;

/**
 * A catalog's own icon button at the head's very end (`c-catalog-head` `action`): its icon, its name (the tooltip), and either what a press does (`press`) or a menu of rows (`menu`, each pick reported to `pick`).
 * `reason` refuses it: why it cannot work now (another device than this PC), said by its tooltip.
 */
export interface CatalogHeadAction {
  icon: IconName;
  label: string;
  reason?: string | undefined;
  press?: () => void;
  menu?: readonly MenuEntry[];
  pick?: (value: string) => void;
}

/** The folder button every catalog's head ends with: `folder-eye`, «Відкрити теку»; `reason` (another device) refuses it, `press` opens the catalog's own folder. */
export const folderAction = (reason: string | undefined, press: () => void): CatalogHeadAction => ({
  icon: 'folder-eye',
  label: w().common.openFolder,
  reason,
  press,
});

/** What `c-catalog-pane` hands the head besides its v-models: the sorts in the order the menu lists them, the chosen one, the filter fields and their counts, and the catalog's own button. */
export interface CatalogHeadView {
  sorts: readonly SortOption[];
  sort: string;
  fields: readonly CatalogField[];
  /** The counts of the fields; empty until the popover has asked. */
  facets: readonly Facet[];
  /** How many rows each provider has under the query: the head's provider choice (`filters.provider` is its state); left out, the catalog has no such choice. */
  providers?: readonly ProviderCount[];
  /** The catalog's own button at the row's end; none leaves the row as it was. */
  action?: CatalogHeadAction;
}

/** What `c-catalog-pane` hands the rows (the props of `c-catalog-rows` but its test prefix, which the pane takes itself). */
export interface CatalogRowsView {
  rows: readonly CatalogRow[];
  list: HubListState;
  /** The status line's parts; the line keeps its height with none. */
  status?: readonly string[];
  /** The status line is a failure (a helper that did not start): the secondary tone and `role="alert"`. */
  alert?: boolean;
  /** Which of the status parts the failure is; the whole line when absent. */
  alertParts?: { from: number; count: number } | undefined;
  /** The one button at the status line's end that mends the state it reports; none at rest. */
  statusAction?: { icon: IconName; label: string; reason?: string | undefined } | null;
  /** The last refusal of a download, as one fact line; null at rest. */
  refusal?: string | null;
  /** The catalog's own empty state: its icon and words. */
  none: { icon: IconName; text: string };
  thumbIcon?: IconName;
  /** The catalog's own empty state (`none`) still ends with «Показати всі»: its words are for a cut the user made that the button clears (a source with nothing for this model). */
  offerAll?: boolean;
  /** The row a context menu is open for, kept lit; null at rest. */
  menuId?: string | null;
}

/**
 * The head of a catalog's pane for its view store: `head` is what `c-catalog-pane` takes (the catalog's `sorts`, the chosen one, the fields and the counts of the list), and `pickSort` is the
 * pane's `sort` event, which sets the view's sort when it names one of the catalog's (`isSort`). `counts.action` is the catalog's own button, when it has one.
 */
export function useCatalogHead<Sort extends string>(
  view: { sort: Sort },
  sorts: readonly SortOption[],
  isSort: (value: string) => value is Sort,
  counts: {
    fields: Readonly<Ref<readonly CatalogField[]>>;
    facets: Readonly<Ref<readonly Facet[]>>;
    /** The provider counts of the head's choice. */
    providers?: Readonly<Ref<readonly ProviderCount[]>>;
    /** The catalog's own button (`folderAction`). */
    action?: Readonly<Ref<CatalogHeadAction>>;
  },
) {
  const head = computed<CatalogHeadView>(() => ({
    sorts,
    sort: view.sort,
    fields: counts.fields.value,
    facets: counts.facets.value,
    ...(counts.action === undefined ? {} : { action: counts.action.value }),
    ...(counts.providers === undefined ? {} : { providers: counts.providers.value }),
  }));
  function pickSort(sort: string): void {
    if (isSort(sort)) {
      view.sort = sort;
    }
  }
  return { head, pickSort };
}
