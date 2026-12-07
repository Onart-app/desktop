<script setup lang="ts">
import { computed } from 'vue';

import {
  collectionsOf,
  useCollectionActs,
  useCollections,
} from '../../../entities/collection/index.ts';
import { useScopeWorkspace } from '../../../entities/project/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CMenu } from '../../../shared/ui/index.ts';

import type { FrameId } from '@onart/contracts';
import type { PressPoint } from '../../../shared/lib/index.ts';
import type { MenuEntry } from '../../../shared/ui/index.ts';

/** The value of «Нова добірка», which no collection id equals. */
const NEW_ROW = 'new';

/**
 * `<c-collect-menu v-model:open :point :ids />` — the list «До добірки…» opens: one row per collection of the workspace on
 * screen (its icon, name and count of frames), then, after a divider, «Нова добірка». A pick puts `ids` into that collection at once (a toast
 * with «Скасувати»); «Нова добірка» saves to a collection it makes there and then, named «Нова добірка» (the first free name), and the
 * panel's foot opens the name for typing — no dialog, no question (ui-controls: save without ceremony); with `keepName` (the viewer, whose foot is
 * behind it and whose keys a field there would take) the collection keeps that name and the toast names it. It hangs from `point`
 * (the menu's own, or the selection bar's button), as a context menu does; on the phone it is a sheet.
 */
const props = defineProps<{
  /** Where the list opens. */
  point: PressPoint;
  /** The frames it puts, fixed when it was asked for (the selection may change under an open menu). */
  ids: readonly FrameId[];
  /** A finger asked: no row takes focus. */
  byTouch?: boolean;
  /** «Нова добірка» keeps its default name: the foot opens no name box for it. Default false. */
  keepName?: boolean;
}>();
const open = defineModel<boolean>('open', { default: false });

const workspaceId = useScopeWorkspace();
const all = useCollections();
const acts = useCollectionActs();
const here = computed(() => collectionsOf(all.data.value, workspaceId.value));

const entries = computed<MenuEntry[]>(() => [
  ...here.value.map((one): MenuEntry => ({
    value: one.id,
    label: one.name,
    icon: 'collection',
    ...(one.count === 0 ? {} : { meta: String(one.count) }),
  })),
  ...(here.value.length === 0 ? [] : (['sep'] as const)),
  { value: NEW_ROW, label: w().web.features.frameActions.newSelection, icon: 'add' },
]);

function onAction(value: string): void {
  if (value === NEW_ROW) {
    void acts.create(
      props.ids,
      workspaceId.value,
      here.value.map((one) => one.name),
      props.keepName !== true,
    );
    return;
  }
  const picked = here.value.find((one) => one.id === value);
  if (picked !== undefined) {
    void acts.put(picked, props.ids);
  }
}
</script>

<template>
  <c-menu
    v-model:open="open"
    mode="action"
    :anchor="point"
    :by-touch="byTouch ?? false"
    :entries="entries"
    @action="onAction"
  />
</template>
