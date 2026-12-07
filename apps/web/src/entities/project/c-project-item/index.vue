<script setup lang="ts">
import { PROJECT_NAME_MAX } from '@onart/contracts';

import { w } from '../../../shared/i18n/index.ts';
import { projectName } from '../../../shared/lib/index.ts';
import CProjectRowField from '../c-project-row-field/index.vue';
import CProjectRow from '../c-project-row/index.vue';
import { keyboardFocusFlag, projectKey, projectListKey } from '../project-keys.ts';
import { collectionIcon, folderMissing } from '../project-line.ts';
import { useProjectNameTaken } from '../name-taken.ts';
import { useRenameProject } from '../rename.ts';

import type { FrameId, ProjectEntry } from '@onart/contracts';
import type { PressPoint } from '../../../shared/lib/index.ts';
import type { ListKey } from '../project-keys.ts';

const t = () => w().web.entities.project;

/**
 * `<c-project-item :project :current :busy :renaming :menu-open @select @menu @rename @done />` — one project row of the
 * left panel: a `c-project-row` with its frame count (the entry's `frames`) that opens the project, asks for its menu
 * (a right click, the menu key, a long press), starts its rename on F2 or a double-click and asks to delete on Del (to the trash) or Shift+Del (for good), `projectKey`. While `renaming`
 * the row is a box around a `c-name-field` wearing the row's text, with the count in its aside until ✓ takes its
 * place; the field saves through `useRenameProject` (toasts on a refusal), says a taken name as it is typed (`useProjectNameTaken`) and says `done` when the edit ends, saved or
 * dropped. Frames carried by the pointer can be released onto the row (`frames`; a drop target of
 * `registerDropTarget`, the open hand over it, the row lit like an open menu's while they are over it); the current
 * project's row and a row being renamed take none (a handed drag, the shell's OS drag coming back, is taken through `dragover` / `drop` and `readFrameDrag()`). `busy` is the project being deleted: its name breathes; `menuOpen` keeps the row tinted while its menu or sheet is open; `dragged` tints it the same while the list drags it, and `aimed` (the pointer aims at a first pin) adds a near-white outline. A press on the row goes up as `press` (the list follows it). A project whose folder is gone (`folderMissing`) wears the folder with an ✕ in the icon slot and the tooltip «Теку не знайдено»: nothing shifts, no surface rests on the row, and the fix is the menu's «Змінити теку…». The list places it.
 */
const props = withDefaults(
  defineProps<{
    project: ProjectEntry;
    /** The project in the route. */
    current: boolean;
    /** A delete is running on this project. */
    busy: boolean;
    /** The name is being edited in place. */
    renaming: boolean;
    /** The row's menu or sheet is open: it stays tinted. */
    menuOpen?: boolean;
    /** The row is being dragged to another place: tinted like an open menu's row. */
    dragged?: boolean;
    /** The dragged row's pointer aims at the pin: the row wears a near-white outline, which takes no room. */
    aimed?: boolean;
  }>(),
  { menuOpen: false, dragged: false, aimed: false },
);

const emit = defineEmits<{
  /** The row was pressed. */
  select: [];
  /** The row asked for its menu, at this point of the screen, by a finger or not. */
  menu: [point: PressPoint, byTouch: boolean];
  /** F2 or a double-click: the name should become a field. */
  rename: [];
  /** Del (`purge` false: to the trash) or Shift+Del (`purge`: for good, after the question) on the focused row. */
  delete: [purge: boolean];
  /** The edit ended: the row is a button again. */
  done: [];
  /** Frames carried by the pointer were released onto the row. */
  frames: [ids: FrameId[]];
  /** A press on the row (the list decides whether it becomes a drag of the project). */
  press: [event: PointerEvent];
  /** An arrow, Home, End or a letter pressed on a row the keyboard brought the focus to: the list moves the cursor. */
  walk: [key: ListKey];
}>();

const renameProject = useRenameProject();
const takenBy = useProjectNameTaken();

const keyboardFocus = keyboardFocusFlag();

/**
 * Del and Shift+Del belong to a row only when the keyboard itself brought the focus there (`keyboardFocusFlag`: the keyup of Tab, ended
 * by `focusout`). A row focused by a press, or by a menu's close returning the focus by script, leaves them to the gallery (the
 * selection, the tile under the pointer): no `preventDefault`, no stop.
 */
function onKeydown(event: KeyboardEvent): void {
  const key = projectKey(event);
  const walk = keyboardFocus.active() && key === null ? projectListKey(event) : null;
  if (walk !== null) {
    // the list owns these keys now: the gallery's arrows and the page's single-letter keys stay out of it
    event.preventDefault();
    event.stopPropagation();
    if (!(event.repeat && walk.kind === 'letter')) {
      emit('walk', walk);
    }
    return;
  }
  if (key === 'rename') {
    event.preventDefault();
    emit('rename');
  } else if (key !== null && keyboardFocus.active()) {
    event.preventDefault();
    emit('delete', key === 'purge');
  }
}
</script>

<template>
  <c-project-row-field
    v-if="renaming"
    :icon="collectionIcon(project, current)"
    :name="project.name"
    :current="current"
    :count="project.frames"
    :field-label="t().nameLabel"
    :maxlength="PROJECT_NAME_MAX"
    :save="(name) => renameProject(props.project, name)"
    :taken="takenBy(project)"
    :data-project-id="project.id"
    @close="emit('done')"
  />
  <c-project-row
    v-else
    :class="{ 'c-project-item_aimed': aimed }"
    :icon="collectionIcon(project, current)"
    :hint="project.folderMissing === true ? folderMissing() : undefined"
    :label="projectName(project)"
    :count="project.frames"
    :current="current"
    :busy="busy"
    :menu-open="menuOpen || dragged"
    :takes-frames="!current"
    :data-project-id="project.id"
    @click="emit('select')"
    @frames="(ids) => emit('frames', ids)"
    @pointerdown="(event: PointerEvent) => emit('press', event)"
    @menu="(point, byTouch) => emit('menu', point, byTouch)"
    @keydown="onKeydown"
    @keyup="keyboardFocus.keyup"
    @focusout="keyboardFocus.focusout"
    @dblclick="emit('rename')"
  />
</template>

<style lang="sass" scoped>
// the target of a first pin: the dragged row itself wears the focus ring's near-white line; an outline takes no room and
// follows the row's squircle
.c-project-item_aimed
  +focus-ring
</style>
