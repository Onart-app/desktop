<script setup lang="ts">
import { CNameField } from '../../../shared/ui/index.ts';
import CProjectRow from '../c-project-row/index.vue';

import type { IconName } from '../../../shared/ui/index.ts';

/**
 * `<c-project-row-field icon :name :count :current field-label :maxlength :save @close />` — a row of the left panel while its name is
 * edited in place (a project's, a collection's): the `c-project-row` is a box around a `c-name-field` wearing the name, with the count in
 * the field's aside until ✓ takes its place. Enter or ✓ calls `save(name)`, Esc and a click away drop; `close` says the edit ended.
 */
defineProps<{
  icon: IconName;
  name: string;
  count: number;
  current: boolean;
  /** What the field is called to a screen reader («Назва колекції»). */
  fieldLabel: string;
  maxlength: number;
  /** Stores a new name (trimmed): `true` ends the edit, `false` keeps the text. */
  save: (name: string) => Promise<boolean>;
  /** Whether a typed name is another's: the field says so as it is typed (`c-name-field`). */
  taken?: ((name: string) => boolean) | undefined;
}>();
const emit = defineEmits<{
  close: [];
}>();
</script>

<template>
  <c-project-row :icon="icon" :label="name" :current="current" :count="count">
    <template #default="{ count: shown }">
      <c-name-field
        spread
        autofocus
        text="body"
        :label="fieldLabel"
        :name="name"
        :maxlength="maxlength"
        :save="save"
        :taken="taken"
        @close="emit('close')"
      >
        <template #aside>
          <span v-if="shown" class="c-project-row-field__count">{{ shown }}</span>
        </template>
      </c-name-field>
    </template>
  </c-project-row>
</template>

<style lang="sass" scoped>
// the count beside a name being renamed: the nav row's own look
.c-project-row-field__count
  +text(hint)
  font-variant-numeric: tabular-nums
</style>
