<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { COLLECTION_NAME_MAX } from '@onart/contracts';

import { CProjectRow, CProjectRowField } from '../../../entities/project/index.ts';

import type { Collection, FrameId } from '@onart/contracts';
import type { PressPoint } from '../../../shared/lib/index.ts';

/**
 * `<c-collection-row :collection :current :renaming :menu-open :save @select @menu @rename @done />` — one collection of the left
 * panel's foot: a `c-project-row` with the collection icon, its name and the count of its active frames, which answers a
 * press, a right click, the menu key and a long press as every row of the foot does; a double-click asks to rename. While `renaming`
 * it is a `c-project-row-field`, as a project's; `done` says the edit ended.
 */
withDefaults(
  defineProps<{
    collection: Collection;
    /** The collection in the route. */
    current: boolean;
    /** The name is being edited in place. */
    renaming: boolean;
    /** The row's menu is open: it stays tinted. */
    menuOpen?: boolean;
    /** Carried frames may be released on the row (not in the trash, whose frames can only be restored). */
    takesFrames?: boolean;
    /** Stores a new name (trimmed): `true` ends the edit, `false` keeps the text. */
    save: (name: string) => Promise<boolean>;
    /** Whether a typed name is another collection's of the workspace: the field says so as it is typed. */
    taken?: ((name: string) => boolean) | undefined;
  }>(),
  { menuOpen: false, takesFrames: true, taken: undefined },
);
const emit = defineEmits<{
  select: [];
  menu: [point: PressPoint, byTouch: boolean];
  rename: [];
  done: [];
  /** Frames carried by the pointer were released on the row. */
  frames: [ids: FrameId[]];
}>();
</script>

<template>
  <c-project-row-field
    v-if="renaming"
    icon="collection"
    :name="collection.name"
    :count="collection.count"
    :current="current"
    :field-label="w().web.widgets.cProjectsPanel.selectionName"
    :maxlength="COLLECTION_NAME_MAX"
    :save="save"
    :taken="taken"
    :data-collection-id="collection.id"
    @close="emit('done')"
  />
  <c-project-row
    v-else
    icon="collection"
    :label="collection.name"
    :count="collection.count"
    :current="current"
    :menu-open="menuOpen"
    :takes-frames="takesFrames && !current"
    :data-collection-id="collection.id"
    @click="emit('select')"
    @frames="(ids) => emit('frames', ids)"
    @menu="(point, byTouch) => emit('menu', point, byTouch)"
    @dblclick="emit('rename')"
  />
</template>
