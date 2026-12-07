<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, ref } from 'vue';

import { HUB_DOWNLOAD_REFUSALS, useEndReached } from '../../lib/index.ts';
import CEmptyState from '../c-empty-state/index.vue';
import CHubWait from '../c-hub-wait/index.vue';
import CSettingsGate from '../c-settings-gate/index.vue';

import type { EmptyKind } from '../../lib/index.ts';
import type { IconName } from '../icons/registry.ts';

/**
 * `<c-hub-list test-prefix="llm" :count="rows.length" :pending :failed :more :loading :empty="…" :none="{ icon: 'llm', text: 'Моделей немає' }" @more>`
 * `<c-catalog-card v-for … /></c-hub-list>` — the body of a catalog's list, the same in «Моделі зображень», «LoRA» and «Асистент»: the
 * rows the parent puts in the slot (`li`s, flush between hairlines), or the wait (the running bar and «Отримання списку», centred; the studio's silence) and the
 * empty state — the network's, a search's, the filters' or the catalog's own (`none`). While `more` pages remain an end marker follows the
 * rows, and `@more` asks for the next one whenever the marker is within about a screen of the view (a re-armed observer, no «Ще» button).
 * The `empty` slot is the empty state's next step (a button after its words). The `after` slot stands under the rows or the empty state (the «Асистент» wide-search row). The parent decides the rows and which empty state;
 * this draws what it is given. The network's empty state ends with the retry icon (`@retry`: the parent asks the list again); the empty state is `c-empty-state`, its icon large. Test ids: `<test-prefix>-list`, `-end` and the empty state's `-empty`; the wait's own are the gate's.
 */
const props = defineProps<{
  testPrefix: string;
  /** How many rows the slot holds: none draws the empty state. */
  count: number;
  /** The first page is on its way: «Завантаження списку». */
  pending: boolean;
  /** The studio did not answer: «Бекенд не відповідає». */
  failed: boolean;
  /** Another page follows the rows: the end marker is drawn and asks for it. */
  more: boolean;
  /** The next page is on its way. */
  loading?: boolean;
  /** Which empty state to draw when there are no rows. */
  empty: EmptyKind;
  /** The catalog's own empty state: its icon and words («Моделей немає»). */
  none: { icon: IconName; text: string };
}>();
const emit = defineEmits<{ more: []; retry: [] }>();

/** What the first page's wait says over its bar. */
const WAIT = computed(() => w().web.shared.ui.hub.waitList);
defineSlots<{ default?: () => unknown; empty?: () => unknown; after?: () => unknown }>();

/** The empty states every catalog says the same way; `none` is the catalog's own. */
const sharedEmpty = (): Readonly<
  Record<Exclude<EmptyKind, 'none'>, { icon: IconName; text: string }>
> => ({
  network: { icon: 'wifi-off', text: HUB_DOWNLOAD_REFUSALS.offline },
  search: { icon: 'search', text: w().web.shared.ui.hub.nothingFound },
  saved: { icon: 'search', text: w().web.shared.ui.hub.notInSaved },
  filters: { icon: 'filter', text: w().web.shared.ui.hub.noModelsForFilters },
});

const emptyView = computed(() =>
  props.empty === 'none' ? props.none : sharedEmpty()[props.empty],
);

const end = ref<HTMLElement | null>(null);
useEndReached(
  end,
  () => [props.count, props.more, props.loading],
  () => {
    if (props.more && props.loading !== true) {
      emit('more');
    }
  },
);
</script>

<template>
  <div class="c-hub-list" :class="{ 'c-hub-list_failed': failed && !pending }">
    <c-settings-gate :pending="pending" :failed="failed" :pending-text="WAIT">
      <template v-if="count > 0">
        <ul class="c-hub-list__rows" :data-testid="`${testPrefix}-list`">
          <slot />
        </ul>
        <div v-if="more" ref="end" class="c-hub-list__end" :data-testid="`${testPrefix}-end`">
          <c-hub-wait v-if="loading === true" class="c-hub-list__next" />
        </div>
      </template>
      <c-empty-state
        v-else
        :icon="emptyView.icon"
        :text="emptyView.text"
        :retry="empty === 'network'"
        :data-testid="`${testPrefix}-empty`"
        @retry="emit('retry')"
      >
        <slot name="empty" />
      </c-empty-state>
      <slot name="after" />
    </c-settings-gate>
  </div>
</template>

<style lang="sass" scoped>
// the list's body fills what the catalog leaves, so the wait and the empty state stand in the middle of it
.c-hub-list
  display: flex
  flex: 1
  flex-direction: column

// the error says its one line clear of the hairline above
.c-hub-list_failed
  padding: space(3) 0

.c-hub-list__rows
  display: flex
  flex-direction: column
  margin: 0
  padding: 0

// the marker the observer watches, below the last row; while the next page is on its way the bar stands in it
.c-hub-list__end
  min-height: size(hairline)

.c-hub-list__next
  padding-block: space(6)
</style>
