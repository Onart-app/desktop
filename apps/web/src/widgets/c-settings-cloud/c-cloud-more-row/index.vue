<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { CButton, CPageRow } from '../../../shared/ui/index.ts';

/**
 * `<c-cloud-more-row :more data-testid="server-more" @show />` — «Ще N» at the end of a page's models: a quiet button that sends `show` to list the rest in place. The owner draws it only while `more` is above 0.
 */
defineProps<{ more: number }>();
defineEmits<{ show: [] }>();
// the attributes (the test id) belong to the button, not to the row
defineOptions({ pageItem: true, inheritAttrs: false });
</script>

<template>
  <c-page-row>
    <c-button quiet compact v-bind="$attrs" @click="$emit('show')">{{
      w().web.widgets.cSettingsCloud.moreModels(more)
    }}</c-button>
  </c-page-row>
</template>
