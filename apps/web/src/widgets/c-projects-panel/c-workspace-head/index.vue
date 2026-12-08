<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { workspaceName } from '../../../shared/lib/index.ts';
import { computed, ref, watch } from 'vue';

import {
  CWorkspaceMark,
  CWorkspaceMenu,
  CWorkspaceTrigger,
} from '../../../entities/workspace/index.ts';

import type { ProjectId, Workspace, WorkspaceId } from '@onart/contracts';

/**
 * `<c-workspace-head :workspace :workspaces :can-delete @select @enter-session @look @settings @rename @remove />` — the projects panel's title: two
 * controls. The workspace's mark (`c-workspace-mark`: its tile, a 36 px box, 44 px on the phone, 4 px before the name) says `look` — the
 * panel owns the settings popover and hangs it from the mark, `el` — and the name with its chevron opens the menu (a bottom sheet on the
 * phone, `c-workspace-menu`), which switches: «Новий простір» — the workspace is made at once, becomes the current one and its
 * settings open with the name selected —, every workspace in the user's order with its tile (`select` carries the one picked; the current one
 * stands on the fill), and last «Анонімний сеанс» (`enter-session` carries the project of the session it starts or enters; while the session
 * lives the row ends with its red end button); every workspace row ends with a grey settings button, shown on the row's hover, that says
 * `settings` with the row's id (the menu closes, nothing is switched); a right click or a long press on a row opens that workspace's own menu over the dropdown, which says `rename` or `remove` with the row's id. It is a drop target for frames: the panel registers `root` and lights the head with `dropping`; presses on the two controls are not touched. Draws nothing until a workspace is known. The anonymous session
 * draws no panel: its head is the gallery line's (`c-session-head`).
 */
defineProps<{
  /** The workspace on screen; null until the list is there. */
  workspace: Workspace | null;
  /** The user's workspaces in their order. */
  workspaces: readonly Workspace[];
  /** The settings popover of the mark is open (the mark stands pressed). */
  settingsOpen?: boolean;
  /** Frames carried by the pointer are over the head (it takes a drop, the panel registers it): it is lit like a project row. */
  dropping?: boolean;
  /** A workspace's own menu in the dropdown has «Видалити простір» (the PC, and not for the only workspace). */
  canDelete?: boolean;
}>();
const emit = defineEmits<{
  /** A workspace was picked (or just made): the page shows it. */
  select: [id: WorkspaceId];
  /** The anonymous session is on: the page shows its project. */
  'enter-session': [projectId: ProjectId];
  /** The mark was pressed: the panel opens or closes the settings popover. */
  look: [];
  /** The settings button of another workspace's row was pressed: the panel opens that workspace's popover; the menu has closed. */
  settings: [id: WorkspaceId];
  /** «Перейменувати» of a workspace's own menu in the dropdown: the panel opens that workspace's popover with its name selected. */
  rename: [id: WorkspaceId];
  /** «Видалити простір» of a workspace's own menu in the dropdown: the panel opens its delete wizard. */
  remove: [id: WorkspaceId];
  /** The menu opened: a settings popover hung from the name stands under it, so the panel closes it. */
  menu: [];
}>();

/** Why the workspace's mark stands 4 px before its name (`rig gaps` skips a box that wears it). */
const MARK_GAP_REASON =
  'the workspace’s mark is a title’s picture: it stands 4 px before the name, as a mark of a card or a page does';

const root = ref<HTMLElement | null>(null);
const mark = ref<InstanceType<typeof CWorkspaceMark> | null>(null);
const trigger = ref<InstanceType<typeof CWorkspaceTrigger> | null>(null);
const open = ref(false);
watch(open, (isOpen) => {
  if (isOpen) {
    emit('menu');
  }
});

defineExpose({
  /** The head itself: the place frames are dropped on (the mark, the name and the room after it). */
  root,
  /** The mark: what the current workspace's settings popover hangs from. */
  el: computed(() => mark.value?.el ?? null),
  /** The name with its chevron: where the menu was, so another workspace's settings popover hangs from it. */
  triggerEl: computed(() => trigger.value?.el ?? null),
});
</script>

<template>
  <div ref="root" class="c-workspace-head" :class="{ 'c-workspace-head_drop': dropping === true }">
    <template v-if="workspace !== null">
      <c-workspace-mark
        ref="mark"
        class="c-workspace-head__mark"
        :workspace="workspace"
        :open="settingsOpen === true"
        :label="w().web.entities.workspace.menu.settings"
        :data-gap-free="MARK_GAP_REASON"
        data-testid="workspace-head-mark"
        @press="emit('look')"
      />
      <c-workspace-trigger
        ref="trigger"
        :open="open"
        data-testid="workspace-head"
        @click="open = !open"
      >
        {{ workspaceName(workspace) }}
      </c-workspace-trigger>
      <c-workspace-menu
        v-model:open="open"
        :anchor="trigger?.el ?? null"
        :workspaces="workspaces"
        :current-id="workspace.id"
        settings
        :can-delete="canDelete === true"
        @select="(id) => emit('select', id)"
        @enter-session="(projectId) => emit('enter-session', projectId)"
        @settings="(id) => emit('settings', id)"
        @rename="(id) => emit('rename', id)"
        @remove="(id) => emit('remove', id)"
      />
    </template>
  </div>
</template>

<style lang="sass" scoped>
.c-workspace-head
  display: flex
  flex: 1
  align-items: center
  // the 4 px between the mark's box and the name
  gap: space(1)
  min-width: 0
  +squircle(sm)
  +transition(background-color)

// frames carried onto the head: lit like a project row is (the drag layer)
.c-workspace-head_drop
  background: state(drag)

.c-workspace-head__mark
  flex: none
  // the tile, not its box, stands on the panel's 16 px line
  margin-left: -(space(1))
</style>
