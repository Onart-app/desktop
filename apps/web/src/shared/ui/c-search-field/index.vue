<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { ref } from 'vue';

import { isEnter, isEscape, useSearchDraft } from '../../lib/index.ts';
import CIconButton from '../c-icon-button/index.vue';
import CIcon from '../icons/c-icon/index.vue';

/**
 * `<c-search-field :search placeholder @update:search @submit @close />` — the one search field of the studio (the catalogs' head, the gallery's
 * head): a plain field with no fill, the search icon, the typed text and a clear × inside. What is typed is applied (`update:search`) 150 ms
 * after the last key, Enter applies at once and says `submit`. The field has no height of its own: the row that holds it sets it (32 px in a
 * catalog's head, 36 px in the gallery's). The input's `data-testid` is `testid` and the clear's is `<testid>-clear`.
 * By default Esc with a typed text empties the field and the window around stays, and Esc on an empty field goes on to close the window,
 * the × showing only while there is a text. With `closable` the field is a part that can be put away (the gallery's search): the × is always
 * there, Esc closes at once, whatever is typed (`close`; the text is the caller's to drop), and the × on an empty field closes too.
 */
const props = withDefaults(
  defineProps<{
    /** The applied search text. */
    search: string;
    placeholder?: string;
    /** The field can be put away: see above. */
    closable?: boolean;
    testid?: string;
  }>(),
  { closable: false, testid: 'catalog-search' },
);
const emit = defineEmits<{
  'update:search': [text: string];
  /** Enter in the field (the typed text is applied first). */
  submit: [];
  /** `closable`: Esc, or the × on an empty field. */
  close: [];
}>();

const { draft, flush } = useSearchDraft(
  () => props.search,
  (text) => {
    emit('update:search', text);
  },
);
const input = ref<HTMLInputElement | null>(null);

function onKey(event: KeyboardEvent): void {
  if (isEnter(event)) {
    // the pause has not run out yet: the search Enter asks about is what is typed now
    flush();
    emit('submit');
  } else if (isEscape(event) && props.closable) {
    event.preventDefault();
    event.stopPropagation();
    emit('close');
  } else if (isEscape(event) && draft.value !== '') {
    // a typed text is the field's draft: Esc empties it and the window around stays; Esc on an empty field goes on to close the window
    event.preventDefault();
    clear();
  }
}

/** The × empties the field; on an empty `closable` field it closes it. */
function clear(): void {
  if (props.closable && draft.value === '') {
    emit('close');
    return;
  }
  draft.value = '';
  flush();
}

defineExpose({
  /** Focuses the input. */
  focus: () => {
    input.value?.focus();
  },
});
</script>

<template>
  <label class="c-search-field">
    <c-icon class="c-search-field__icon" name="search" />
    <input
      ref="input"
      v-model="draft"
      class="c-search-field__input"
      type="text"
      :placeholder="placeholder ?? w().common.search"
      :aria-label="placeholder ?? w().common.search"
      :data-testid="testid"
      @keydown="onKey"
    />
    <c-icon-button
      v-if="draft !== '' || closable"
      class="c-search-field__clear"
      icon="close"
      size="compact"
      :label="w().common.clear"
      :data-testid="`${testid}-clear`"
      @click="clear"
    />
  </label>
</template>

<style lang="sass" scoped>
// a field has no fill, no border and no radius: the icon at the gutter's edge, the text, the clear ×; the row sets the height
.c-search-field
  display: flex
  align-items: center
  gap: space(2)
  min-width: 0
  padding: 0
  cursor: text

.c-search-field__icon
  flex: none
  +tone(2, icon)

.c-search-field__input
  flex: 1 1 auto
  +field(body)
  // as high as the clear × beside it, so the field's boxes stand in one height
  height: size(icon-btn-sm)
  padding: 0

// the clear × sits inside the field, at its right inset
.c-search-field__clear
  flex: none
</style>
