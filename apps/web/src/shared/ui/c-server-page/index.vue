<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';

import { PHONE_QUERY, useMediaQuery } from '../../lib/index.ts';
import { serverName } from '../c-menu/server-row.ts';
import CPage from '../c-page/index.vue';

import type { PageHeadSpec } from '../c-page/page-spec.ts';
import type { ComponentPublicInstance } from 'vue';

/**
 * `<c-server-page test-prefix="llm" title="Асистент" block><template #actions>…</template><c-page-row …/></c-server-page>` — the frame of a block for a server of someone else's («Хмарні моделі»: the assistant's and the image models'):
 * a `c-page` whose head is the `title` («Інший сервер» by default), the `actions` slot at the head's end (the block's one primary button) and the default slot for the block's own rows (`c-page-row`). A `block` of a section has no ←
 * and takes no focus; as a page in place of a list it has ← «Назад» [Esc], where focus lands (on the phone the settings bar has the «Назад», so the head draws none). The page is a section root, so a click on its text keeps the keys in the settings.
 */
const props = withDefaults(
  defineProps<{
    /** The block's test prefix: ← is `data-<prefix>-back`, `<prefix>-back` and `<prefix>-detail-title`. */
    testPrefix: string;
    /** The head's name; the one word for another server by default. */
    title?: string;
    /** The frame is a block of a section: no ←, no focus taken. */
    block?: boolean;
  }>(),
  { title: () => serverName(), block: false },
);
const emit = defineEmits<{ back: [] }>();
// the phone's settings bar has the «Назад» (it steps back from this page as Esc does): the head draws none, once per screen
const phone = useMediaQuery(PHONE_QUERY);
defineSlots<{ default?: () => unknown; actions?: () => unknown }>();

const head = computed<PageHeadSpec>(() => ({
  testPrefix: props.testPrefix,
  title: props.title,
  phone: phone.value || props.block,
}));

const root = ref<ComponentPublicInstance | null>(null);
onMounted(() => {
  if (props.block) {
    return;
  }
  root.value?.$el.querySelector(`[data-${props.testPrefix}-back]`)?.focus();
});
</script>

<template>
  <c-page ref="root" :head="head" tabindex="-1" @back="emit('back')">
    <template #actions><slot name="actions" /></template>
    <slot />
  </c-page>
</template>
