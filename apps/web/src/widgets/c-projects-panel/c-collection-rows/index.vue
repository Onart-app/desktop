<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, nextTick, ref } from 'vue';

import {
  collectionNameTaken,
  collectionsOf,
  footRows,
  useCollectionActs,
  useCollections,
  useCollectionStore,
} from '../../../entities/collection/index.ts';
import { CMenu, CNavRow } from '../../../shared/ui/index.ts';
import CCollectionRow from '../c-collection-row/index.vue';

import type { Collection, CollectionId, WorkspaceId } from '@onart/contracts';
import type { PressPoint } from '../../../shared/lib/index.ts';
import type { MenuEntry } from '../../../shared/ui/index.ts';

/**
 * `<c-collection-rows :workspace-id :selected-id @select />` — the collections of the workspace on screen, the rows under «Обране» in the
 * left panel's foot: a press opens a collection's view. The foot never scrolls, so at most `FOOT_COLLECTIONS` rows are
 * drawn; with more, the rest wait behind one «Ще N…» row whose menu lists them (a pick opens one, and it then stands in the foot in
 * place of the last row), and the collection that is open or being named is never among them (`footRows`). A collection is made by saving
 * frames to «Нова добірка» (`useCollectionActs.create`), which asks here (`useCollectionStore`) that its name opens for typing in the row;
 * a double-click or «Перейменувати» in the row's menu does the same later. Frames carried by the pointer and released on a row are put in
 * that collection (`put`, with its «Скасувати»). The menu's «Видалити» deletes at once with «Скасувати», which brings back the open collection open.
 * Draws nothing while the workspace has no collection.
 */
const props = defineProps<{
  /** The workspace on screen; null while it is not known. */
  workspaceId: WorkspaceId | null;
  /** The collection in the route. */
  selectedId: CollectionId | null;
  /** Carried frames may be released on a collection's row (not while the trash is open). */
  takesFrames: boolean;
}>();
const emit = defineEmits<{
  select: [id: CollectionId];
}>();

const all = useCollections();
const store = useCollectionStore();
const acts = useCollectionActs();

const list = computed(() => collectionsOf(all.data.value, props.workspaceId));
const rows = computed(() => footRows(list.value, [props.selectedId, store.renaming]));

// ---- «Ще N…» ----
const moreOpen = ref(false);
const moreRow = ref<InstanceType<typeof CNavRow> | null>(null);
/** What «Ще N…» hangs from: its own row. */
const moreAnchor = computed(() => (moreRow.value?.$el as HTMLElement | undefined) ?? null);
const moreEntries = computed<MenuEntry[]>(() =>
  rows.value.rest.map((one) => ({
    value: one.id,
    label: one.name,
    icon: 'collection',
    ...(one.count === 0 ? {} : { meta: String(one.count) }),
  })),
);

// ---- a row's menu: «Перейменувати» and «Видалити» ----
const menuEntries = computed<MenuEntry[]>(() => [
  { value: 'rename', label: w().web.shared.ui.rename, icon: 'rename' },
  'sep',
  { value: 'delete', label: w().common.delete, icon: 'trash', danger: true },
]);
const menuOpen = ref(false);
const menuFor = ref<Collection | null>(null);
const menuPoint = ref<PressPoint | null>(null);
const menuByTouch = ref(false);

function openMenu(one: Collection, point: PressPoint, byTouch: boolean): void {
  menuFor.value = one;
  menuPoint.value = point;
  menuByTouch.value = byTouch;
  menuOpen.value = true;
}

function onMenuAction(value: string): void {
  const one = menuFor.value;
  if (one === null) {
    return;
  }
  if (value === 'rename') {
    // after the menu has given the focus back, or the field would lose it at once
    void nextTick().then(() => {
      store.ask(one.id);
    });
  } else {
    // the open collection comes back open when the delete is undone: it is a new collection with a new id
    void acts.remove(
      one,
      one.id === props.selectedId ? (again) => emit('select', again.id) : undefined,
    );
  }
}

/** An edit of a name ended: the row goes back to a button and takes the focus the field had. */
async function endRename(id: CollectionId): Promise<void> {
  store.done(id);
  await nextTick();
  document
    .querySelector<HTMLElement>(`[data-collection-id="${id}"]`)
    ?.focus({ preventScroll: true });
}
</script>

<template>
  <!-- the foot's own list holds these rows (a slot of the project list): no list of ours around them -->
  <template v-if="list.length > 0">
    <li v-for="one in rows.shown" :key="one.id">
      <c-collection-row
        :collection="one"
        :current="one.id === selectedId"
        :renaming="one.id === store.renaming"
        :menu-open="menuOpen && menuFor?.id === one.id"
        :takes-frames="takesFrames"
        :save="(name) => acts.rename(one, name)"
        :taken="collectionNameTaken(list, one.id)"
        @frames="(ids) => void acts.put(one, ids)"
        @select="emit('select', one.id)"
        @menu="(point, byTouch) => openMenu(one, point, byTouch)"
        @rename="store.ask(one.id)"
        @done="() => void endRename(one.id)"
      />
    </li>
    <li v-if="rows.rest.length > 0">
      <c-nav-row
        ref="moreRow"
        icon="more"
        :label="w().web.widgets.cProjectsPanel.moreRows(rows.rest.length)"
        quiet
        data-testid="collections-more"
        @click="moreOpen = true"
      />
    </li>
  </template>
  <c-menu
    v-model:open="moreOpen"
    mode="action"
    :anchor="moreAnchor"
    :entries="moreEntries"
    @action="(value) => emit('select', value as CollectionId)"
  />
  <c-menu
    v-model:open="menuOpen"
    mode="action"
    :anchor="menuPoint"
    :by-touch="menuByTouch"
    :entries="menuEntries"
    @action="onMenuAction"
  />
</template>
