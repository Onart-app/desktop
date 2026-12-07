<script setup lang="ts">
import { computed, ref } from 'vue';

import { CMenu } from '../../../shared/ui/index.ts';
import { useWorkspaceActions } from '../actions.ts';
import { useAnonymousStatus } from '../use-anonymous.ts';
import { useWorkspaceMenuActions } from '../use-menu-actions.ts';
import {
  normalWorkspaces,
  WORKSPACE_FIRST_ROW,
  WORKSPACE_REMOVE_ROW,
  WORKSPACE_RENAME_ROW,
  workspaceMenuEntries,
  workspaceRowEntries,
} from '../workspaces.ts';

import type { ProjectId, Workspace, WorkspaceId } from '@onart/contracts';
import type { PressPoint } from '../../../shared/lib/index.ts';
import type { MenuPlace } from '../../../shared/ui/index.ts';

/**
 * `<c-workspace-menu v-model:open :anchor :workspaces :current-id @select @enter-session @settings @rename @remove />` — the menu of the panel head and of the
 * session's head, one owner so the two stay one menu: «Новий простір», every workspace of the user in his order (the
 * one on screen on the control fill, `currentId`), «Анонімний сеанс». `select` carries the workspace picked or just made, `enter-session` the
 * project of the session it starts or enters, `settings` (the panel's head only: `settings`) the workspace whose settings button was pressed. The
 * mouse drags a workspace row to a new place (`workspaces.order`, one toast «Порядок змінено» with «Скасувати»); a right click, the menu key or a
 * finger's long press on a row opens that workspace's own menu over this one, which stays open: «На початок» / «У кінець» (the phone's way, as a
 * collection's row has it; with one workspace none) and, in the panel's head, «Перейменувати» and, last and red, «Видалити простір» (`canDelete`:
 * the PC, and not for the only workspace). A pick there closes both menus; `rename` and `remove` carry the workspace's id for the owner to open its popover or wizard.
 */
const props = defineProps<{
  /** The user's workspaces in their order. */
  workspaces: readonly Workspace[];
  /** The workspace on screen (null: unknown, or the anonymous session): its row stands on the fill. */
  currentId: WorkspaceId | null;
  /** What the menu hangs from. */
  anchor: HTMLElement | null;
  /** The menu belongs to the anonymous session's head: no «Анонімний сеанс» row. */
  inSession?: boolean;
  /** Every workspace row ends with its settings button (the panel's head). */
  settings?: boolean;
  /** A workspace's own menu has «Видалити простір» (only with `settings`). */
  canDelete?: boolean;
}>();
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{
  /** A workspace was picked (or just made): the page shows it. */
  select: [id: WorkspaceId];
  /** The anonymous session is on: the page shows its project. */
  'enter-session': [projectId: ProjectId];
  /** The settings button of a workspace's row was pressed; the menu has closed. */
  settings: [id: WorkspaceId];
  /** «Перейменувати» of a workspace's own menu: the owner opens that workspace's settings popover with its name selected; the menus have closed. */
  rename: [id: WorkspaceId];
  /** «Видалити простір» of a workspace's own menu: the owner opens its delete wizard; the menus have closed. */
  remove: [id: WorkspaceId];
}>();

const act = useWorkspaceMenuActions({
  workspaces: () => props.workspaces,
  select: (id) => {
    emit('select', id);
  },
  enterSession: (projectId) => {
    emit('enter-session', projectId);
  },
  ...(props.settings === true
    ? {
        openSettings: (id: WorkspaceId) => {
          emit('settings', id);
        },
      }
    : {}),
});
const status = useAnonymousStatus();
const { order } = useWorkspaceActions();

const entries = computed(() =>
  workspaceMenuEntries({
    workspaces: props.workspaces,
    currentId: props.currentId,
    inSession: props.inSession === true,
    sessionLive: props.inSession !== true && status.data.value?.active === true,
    settings: props.settings === true,
    order: (id, place) => order(props.workspaces, id, place),
  }),
);

/** A workspace row is picked: the menu is a single choice, so the picked id comes as the model's change (the current one changes nothing). */
function onPick(value: string | readonly string[] | null): void {
  if (typeof value === 'string') {
    act(value);
  }
}

// ---- the menu of a row (the phone's long press, a right click, the menu key) ----
const rowOpen = ref(false);
const rowId = ref<WorkspaceId | null>(null);
const rowAnchor = ref<{ x: number; y: number } | null>(null);
const rowByTouch = ref(false);
const rowEntries = computed(() =>
  rowId.value === null
    ? []
    : workspaceRowEntries(props.workspaces, rowId.value, {
        rename: props.settings === true,
        remove: props.settings === true && props.canDelete === true,
      }),
);

/** A row asked for its menu: it opens at the press over this menu, which stays open. */
function onAsk(value: string, point: PressPoint, byTouch: boolean): void {
  if (!props.workspaces.some((one) => one.id === value)) {
    return;
  }
  rowId.value = value as WorkspaceId;
  rowAnchor.value = { x: point.x, y: point.y };
  rowByTouch.value = byTouch;
  rowOpen.value = rowEntries.value.length > 0;
}

/**
 * A row of the row menu: «На початок» / «У кінець» put the workspace before the first one, or after the last one, of his order; «Перейменувати»
 * and «Видалити простір» ask the owner to open its popover or its wizard. This menu closes after the pick (the owner opens the next thing one
 * tick later: the row menu closes itself after it emits).
 */
function onRowPick(value: string): void {
  const id = rowId.value;
  if (id === null) {
    return;
  }
  if (value === WORKSPACE_RENAME_ROW || value === WORKSPACE_REMOVE_ROW) {
    open.value = false;
    if (value === WORKSPACE_RENAME_ROW) {
      emit('rename', id);
    } else {
      emit('remove', id);
    }
    return;
  }
  const own = normalWorkspaces(props.workspaces);
  const anchor = value === WORKSPACE_FIRST_ROW ? own[0] : own.at(-1);
  if (anchor === undefined) {
    return;
  }
  open.value = false;
  const place: MenuPlace =
    value === WORKSPACE_FIRST_ROW ? { before: anchor.id } : { after: anchor.id };
  void order(props.workspaces, id, place);
}
</script>

<template>
  <c-menu
    v-model:open="open"
    mode="single"
    :model-value="currentId"
    :anchor="anchor"
    :entries="entries"
    @update:model-value="onPick"
    @action="act"
    @ask="onAsk"
  />
  <c-menu
    v-model:open="rowOpen"
    mode="action"
    :anchor="rowAnchor"
    :by-touch="rowByTouch"
    :entries="rowEntries"
    @action="onRowPick"
  />
</template>
