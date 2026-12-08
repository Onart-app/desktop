<script setup lang="ts">
import { computed, ref } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CIcon, CSecretField, CTooltip } from '../../../shared/ui/index.ts';

import type { KeyFieldState } from '../use-cloud-providers.ts';

/**
 * `<c-cloud-key :field :placeholder test-id="server-key" :stored :key-page :tip @forget />` — the write-only «Ключ API» cell of a server or a service (`c-secret-field` with the
 * studio's words): `field` is the owner's state (`useKeyField`, or a connect form's `keyField`; none shows an empty cell), `placeholder` says whether a key is set. A refusal reads on the
 * label line in its own tone (`<test-id>-refused`); otherwise the `facts` slot, which holds by default the link «Де взяти ключ» to `keyPage` with `tip` in its tooltip (`<test-id>-link`).
 * The field's own listeners (`forget`) and attributes go through to the cell.
 */
const props = defineProps<{
  field?: KeyFieldState | undefined;
  /** What the empty cell says: a key is set, or none. */
  placeholder: string;
  /** The cell's test id; the refusal and the link take it with `-refused` and `-link`. */
  testId: string;
  /** A key is stored: the ✕ is offered while nothing is typed. */
  stored?: boolean;
  /** The service's page where a key is given. */
  keyPage?: string | undefined;
  /** How the service is paid and what its key looks like: the link's tooltip. */
  tip?: string | undefined;
}>();

const t = () => w().web.widgets.cSettingsCloud;
const sources = () => w().web.widgets.cSettingsSources;
// a cell with no owner yet (no service picked) holds nothing
const idle: KeyFieldState = {
  draft: ref(''),
  shown: ref(false),
  refused: ref(false),
  edit: () => undefined,
};
const state = computed(() => props.field ?? idle);
const draft = computed({
  get: () => state.value.draft.value,
  set: (text: string) => {
    state.value.draft.value = text;
  },
});
const revealed = computed({
  get: () => state.value.shown.value,
  set: (on: boolean) => {
    state.value.shown.value = on;
  },
});
const refusal = computed(() =>
  state.value.refused.value ? (state.value.word?.value ?? t().keyRefused) : undefined,
);
const linkEl = ref<HTMLElement | null>(null);
</script>

<template>
  <c-secret-field
    v-model="draft"
    v-model:revealed="revealed"
    :label="t().apiKey"
    :placeholder="placeholder"
    :stored="stored === true"
    :forget-label="t().forgetKey"
    :show-label="sources().showKey"
    :hide-label="sources().hideKey"
    :test-id="testId"
    @input="state.edit()"
    @focusout="(event: FocusEvent) => state.onFocusOut?.(event)"
    @keydown="(event: KeyboardEvent) => state.onKeydown?.(event)"
    @keydown.enter="state.submit?.()"
  >
    <template #facts>
      <span
        v-if="refusal !== undefined"
        class="c-cloud-key__refused"
        role="alert"
        :data-testid="`${testId}-refused`"
        >{{ refusal }}</span
      >
      <slot v-else name="facts">
        <a
          v-if="keyPage !== undefined"
          ref="linkEl"
          class="c-cloud-key__link"
          :href="keyPage"
          target="_blank"
          rel="noopener noreferrer"
          :data-testid="`${testId}-link`"
          >{{ t().getKey }}<c-icon name="external-link" /><c-tooltip
            v-if="tip !== undefined"
            :target="linkEl"
            :text="tip"
        /></a>
      </slot>
    </template>
  </c-secret-field>
</template>

<style lang="sass" scoped>
// a refusal on the field's label line, its own tone
.c-cloud-key__refused
  +cell-facts(true)

// the link to the service's key page on the field's facts line: the hint's size in the secondary tone, an icon of the line's height after it
.c-cloud-key__link
  display: inline-flex
  align-items: center
  gap: space(1)
  +text(hint, 2)
  text-decoration: underline
  text-underline-offset: space(.5)
  +can-hover
    &:hover
      +tone(1)

.c-cloud-key__link .c-icon
  width: size(icon-sm)
  height: size(icon-sm)
</style>
