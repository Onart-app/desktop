<script setup lang="ts">
import { computed } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CField, CSettingRow } from '../../../shared/ui/index.ts';

import type { SpendLimit } from '../use-spend-limit.ts';

/**
 * `<c-spend-limit :limit="limit" test-prefix="cloud" :read-only="false" />` — the monthly limit as a cell of a `c-page-row`: the one field «Місячний ліміт, $» (empty is no limit)
 * with the month's spent line on its label line («Цього місяця ≈ $1.20 з $10»), sent on leaving it or Enter, and a text that is no sum reads «Введіть суму більше нуля»;
 * for a device that cannot change settings the same cell is the fact row (`c-setting-row`: the title and the value, the spent line in its tooltip). The images' limit and the
 * assistant's are two uses of it, told apart by the prefix. Test ids: `<prefix>-limit`, `<prefix>-limit-fact`, `<prefix>-limit-refused`, `<prefix>-spent`.
 */
const t = () => w().web.widgets.cSettingsCloud;
const props = defineProps<{
  /** The limit's state (`useSpendLimit`). */
  limit: SpendLimit;
  /** The ids' first word. */
  testPrefix: string;
  /** Another device without the right: the fact, not the field. */
  readOnly: boolean;
}>();
// the state's own refs are what the field edits, not a prop of this component
const state = computed(() => props.limit);
</script>

<template>
  <c-setting-row
    v-if="readOnly"
    :title="t().monthlyLimit"
    :value="limit.fact.value"
    :hint="limit.spentLine.value"
    :data-testid="`${testPrefix}-limit-fact`"
  />
  <c-field
    v-else
    v-model="state.text.value"
    cell
    numeric
    clear-on-focus
    :clear-row="false"
    :label="t().monthlyLimit"
    :placeholder="t().noLimit"
    :data-testid="`${testPrefix}-limit`"
    @focusout="limit.onFocusOut"
    @keydown="limit.onKeydown"
  >
    <template #facts>
      <span
        v-if="limit.refused.value"
        class="c-spend-limit__refused"
        role="alert"
        :data-testid="`${testPrefix}-limit-refused`"
        >{{ t().limitRefused }}</span
      >
      <span v-else :data-testid="`${testPrefix}-spent`">{{ limit.spentLine.value }}</span>
    </template>
  </c-field>
</template>

<style lang="sass" scoped>
// a refused sum on the field's label line, the refusal's own tone
.c-spend-limit__refused
  +cell-facts(true)
</style>
