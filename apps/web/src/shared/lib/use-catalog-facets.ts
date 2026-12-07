import { computed, ref, shallowRef, watch } from 'vue';

import type { Facet } from '@onart/contracts';
import type { MaybeRefOrGetter, Ref } from 'vue';

/** The scope of a facets request beside the list's own input: one field's whole list (a long field became current), or none (every field's commonest values). */
type FacetScope = { field: string; all: true } | null;

/** A catalog's facets query: the scope and the switch go in, the counts come out (`useQuery`'s result has `data`). */
type AskFacets = (
  scope: MaybeRefOrGetter<FacetScope>,
  enabled: MaybeRefOrGetter<boolean>,
) => { readonly data: Readonly<Ref<readonly Facet[] | undefined>> };

/**
 * The counts of a catalog's filter popover, the same for every catalog: they are asked while the catalog is `enabled` (the head draws its filter button only when a field offers a choice) and again after
 * each change of the filters, `expand` asks one field's whole list and replaces that field's facet in `facets` (closing the popover drops it, so the next opening
 * starts from the commonest values again). `ask` is the catalog's facets query bound to its list input.
 */
export function useCatalogFacets(enabled: () => boolean, ask: AskFacets) {
  const open = ref(false);
  const expanded = ref<string | null>(null);
  const base = ask(() => null, enabled);
  // the counts of the last answer: a list that moves to another choice has none for a while, and the head's filter button must not come and go with that
  const kept = shallowRef<readonly Facet[]>([]);
  watch(
    () => base.data.value,
    (now) => {
      if (now !== undefined) {
        kept.value = now;
      }
    },
    { immediate: true },
  );
  const whole = ask(
    () => (expanded.value === null ? null : { field: expanded.value, all: true }),
    () => enabled() && open.value && expanded.value !== null,
  );
  watch(open, (now) => {
    if (!now) {
      expanded.value = null;
    }
  });
  const facets = computed<readonly Facet[]>(() => {
    const field = expanded.value;
    const wholes = new Map((whole.data.value ?? []).map((one) => [one.field, one]));
    return (base.data.value ?? kept.value).map((one) =>
      one.field === field ? (wholes.get(field) ?? one) : one,
    );
  });
  return {
    /** Whether the filter popover is open (the counts are asked while it is). */
    open,
    facets,
    /** A long field became current in the popover: its whole list is wanted. */
    expand: (field: string): void => {
      expanded.value = field;
    },
  };
}
