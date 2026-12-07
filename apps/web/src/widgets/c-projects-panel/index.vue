<script setup lang="ts">
import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';
import { computed, nextTick, ref, watch } from 'vue';

import {
  cachedFrame,
  revivableName,
  useActiveJobs,
  useFrameStore,
} from '../../entities/frame/index.ts';
import { useGalleryMoving } from '../../entities/gallery-move/index.ts';
import {
  CProjectList,
  CProjectPick,
  edgeBack,
  edgesOf,
  useOrderProject,
  usePinProject,
  useProjects,
  useWorkspaceProjects,
} from '../../entities/project/index.ts';
import {
  CWorkspaceLook,
  isAnonymous,
  normalWorkspaces,
  useWorkspaceActions,
  useWorkspaces,
  useWorkspaceStore,
  useWorkspaceSettings,
} from '../../entities/workspace/index.ts';
import { useRemoteRights } from '../../entities/settings/index.ts';
import {
  CPlaceDialog,
  useFootDrops,
  useMoveFrames,
  usePlaceDialog,
  frameActionWords,
  useRestoreFrames,
} from '../../features/frame-actions/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import {
  carriedFrames,
  isLoopbackHost,
  PHONE_QUERY,
  shortcutKeys,
  useDropTarget,
  useMediaQuery,
} from '../../shared/lib/index.ts';
import { CConfirm, CDivider, CIconButton, CMenu } from '../../shared/ui/index.ts';
import CCollectionRows from './c-collection-rows/index.vue';
import CRelocateDialog from './c-relocate-dialog/index.vue';
import CWorkspaceDelete from './c-workspace-delete/index.vue';
import CWorkspaceHead from './c-workspace-head/index.vue';
import {
  DELETE_ROW,
  FIRST_ROW,
  LAST_ROW,
  moveTargetOf,
  projectMenuEntries,
  RELOCATE_ROW,
} from './project-menu.ts';
import { useDeleteProject } from './use-delete-project.ts';
import { useWorkspacePlace } from './use-workspace-place.ts';

import type { CollectionId, FrameId, Project, ProjectId, WorkspaceId } from '@onart/contracts';
import type { PressPoint } from '../../shared/lib/index.ts';
import type { MenuPick } from '../../shared/ui/index.ts';
import type { WorkspaceDeleted } from './use-delete-workspace.ts';

/** The shortcut of the panel's toggle, kept out of the template (a backslash before a quote confuses its analysers). */
const TOGGLE_KEYS = shortcutKeys('window.panels');
/** «Видалити назавжди»: the frame menu's own words for it. */
const purgeLabel = (): string => frameActionWords('purge').label;

/**
 * The left panel «Колекції»: its title on the head's 32 px line with the panel's own toggle at the head's
 * right end (`sidebar-left`, never pressed: the panel itself shows the state), and the project list under it.
 * The panel does not scroll: the head stays, the list's own scroller takes the rest and its foot («Нова колекція», «Обране», the collections, «Кошик»)
 * stays pinned under it. `collapsed` (the panel hidden on a desktop or a tablet, the phone's drawer closed) folds only the body: the head row stays as it is open
 * (the workspace's mark, name and chevron, then the toggle, «Показати колекції»), as wide as its content, followed by a vertical separator (the phone's has none and gives way to the collection's name: its icon stands first, then the workspace, and its width stops where the name's least width and the gallery's «⋯» begin); the list and the foot hide
 * and the panel paints no surface and no line. The parent stands it over the start of the gallery's top line (the toolbar leaves it room by its measured width). Nothing is unmounted (`v-show`): the row menu, the delete question,
 * a rename in progress and the list's scroll survive, so Ctrl+\ during «Видалити назавжди» keeps the open question. The
 * phone's head row is the same open (the drawer's top) and folded (the start of the gallery's line), so it does not move as the drawer opens; the toggle is the one that opens and closes the drawer. The parent places it and sets its width.
 * A project row's menu is the panel's: «Закріпити» / «Відкріпити» (`usePinProject`; the row moves
 * between «Закріплені» and «Колекції», no toast), «Перейменувати» [F2] starts the rename in the row, «У кошик» [Del]
 * (the PC only; disabled with «Іде генерація» while a job of the project waits or runs) sends the project to the trash at once, the page landing
 * on the first other project and the row breathing until the studio has done it, with a toast «Скасувати» that brings it back whole; with Shift held (Shift+click,
 * Shift+Del on the focused row) the row reads «Видалити назавжди» and asks once with the count of the frames that go too (the anonymous session's project, which has no trash, only that); «Змінити теку…» (the PC only) opens a small dialog with the project's folder to retype or pick
 * (`c-relocate-dialog`: a toast with how many frames were found and «Скасувати», or why not in the field). The row whose menu or sheet is open stays tinted until it closes. Frames carried by the
 * pointer from the gallery and released on a project row move there (`useMoveFrames`: the toast with
 * «Скасувати»), and the gallery's selection is dropped; from the trash they are restored into it, with the restore's toast. Released on the workspace's head (its mark and name, open or folded) they open the dialog where frames go (`usePlaceDialog`): «Відновити» for frames from the trash, «Перемістити» for any other.
 */
const props = defineProps<{
  /** The workspace on screen; null until the workspaces are known. */
  workspaceId: WorkspaceId | null;
  selectedId: ProjectId | null;
  favoritesSelected: boolean;
  trashSelected: boolean;
  /** The collection in the route; none elsewhere. */
  collectionSelectedId: CollectionId | null;
  /** Only the head row with the toggle shows (a desktop or a tablet with the panel hidden). */
  collapsed: boolean;
}>();
const emit = defineEmits<{
  select: [projectId: ProjectId];
  /** A workspace was picked in the head's menu (or just made). */
  'select-workspace': [workspaceId: WorkspaceId];
  'select-favorites': [];
  'select-trash': [];
  /** A collection of the foot was picked. */
  'select-collection': [collectionId: CollectionId];
  /** The head's icon was pressed: hide or show the panel. */
  toggle: [];
}>();

const phone = useMediaQuery(PHONE_QUERY);

const projects = useProjects();
const activeJobs = useActiveJobs();
/** The gallery moves to another drive: the studio refuses a delete and a new project meanwhile. */
const moving = useGalleryMoving();
const list = ref<InstanceType<typeof CProjectList> | null>(null);

const move = useMoveFrames();
const pinProject = usePinProject();
const orderProject = useOrderProject();
/** The projects of the workspace on screen in the panel's order: what «Скасувати» of «На початок» / «У кінець» puts back. */
const inWorkspace = useWorkspaceProjects(() => props.workspaceId);
const frameStore = useFrameStore();
const { orpc } = useStudioApi();
const queryClient = useQueryClient();

/** The project a carried frame is in: a frame of the grouped gallery stands in no cached list, it is in the page's. */
const sourceOf = (id: FrameId): ProjectId | undefined =>
  cachedFrame(queryClient, orpc, id)?.projectId ?? props.selectedId ?? undefined;

/** Every frame the pointer carries has the star already: «Обране» would take nothing, so its row stays unlit (a frame not in a cached list counts as lacking it). */
const carriesOnlyStarred = computed(() => {
  const ids = carriedFrames.value;
  return (
    ids !== null &&
    ids.length > 0 &&
    ids.every((id) => cachedFrame(queryClient, orpc, id)?.favorite === true)
  );
});

const { restore } = useRestoreFrames();

/**
 * Frames were carried onto a project row, and go at once: from the trash they are restored into it (`frames.move` refuses a trashed
 * frame), any other moves there, from the project it is in now.
 */
function onFrames(project: Project, ids: readonly FrameId[]): void {
  if (props.trashSelected) {
    void restore(ids, project.id);
    return;
  }
  const items = ids.map((id) => ({ id, from: sourceOf(id) }));
  void move(items, project.id).then((done) => {
    if (done) {
      frameStore.clear();
    }
  });
}

const footDrops = useFootDrops();

/** Frames were carried onto «Кошик»: they go there at once, with «Скасувати», and the selection is let go. */
function onTrashFrames(ids: readonly FrameId[]): void {
  void footDrops.trash(ids).then(() => {
    frameStore.clear();
  });
}

/** The project whose folder the dialog of «Змінити теку…» changes. */
const relocating = ref<Project | null>(null);
const relocateOpen = ref(false);

/** Where the project finder (Ctrl+P) hangs from: the panel's top edge, which stays on screen when the panel is collapsed. */
const FIND_INSET = { x: 16, y: 56 } as const;
const findOpen = ref(false);
const findPoint = ref<PressPoint | null>(null);
const root = ref<HTMLElement | null>(null);

/** Opens the project finder at the panel's top left (the page's Ctrl+P calls it). */
function openFind(): void {
  const box = root.value?.getBoundingClientRect();
  findPoint.value = { x: (box?.left ?? 0) + FIND_INSET.x, y: (box?.top ?? 0) + FIND_INSET.y };
  findOpen.value = true;
}

/** Opens «Змінити теку…» for `project` (the gallery's line under its head asks for it when the folder is gone). */
function openRelocate(project: Project): void {
  relocating.value = project;
  relocateOpen.value = true;
}
defineExpose({ openFind, openRelocate });

const menuOpen = ref(false);
const menuProject = ref<Project | null>(null);
const menuPoint = ref<PressPoint | null>(null);
const menuByTouch = ref(false);

const {
  open: confirmOpen,
  title: confirmTitle,
  deletingId,
  ask: askDelete,
  trash: trashProject,
  confirm: confirmDelete,
} = useDeleteProject({
  selectedId: () => props.selectedId,
  projects: () => projects.data.value ?? [],
  onLeave: (id) => {
    emit('select', id);
  },
});

const workspaces = useWorkspaces();
const lead = computed(() => normalWorkspaces(workspaces.data.value));
const workspace = computed(
  () => workspaces.data.value?.find((one) => one.id === props.workspaceId) ?? null,
);
/**
 * The workspace the settings popover edits: another workspace's, while its row's settings button asked for it, else the one
 * on screen. The id is the workspace's own: a rename, a pick, the delete row and its reason all go to it.
 */
const settingsFor = ref<WorkspaceId | null>(null);
const edited = computed(
  () =>
    (settingsFor.value === null
      ? workspace.value
      : workspaces.data.value?.find((one) => one.id === settingsFor.value)) ?? null,
);
/** The workspace's settings popover, the panel's one: the head's mark opens it. */
const settings = useWorkspaceSettings(() => edited.value);
/** The popover's «Місце» row: where the workspace's new projects are made. */
const placing = useWorkspacePlace(() => edited.value);
const workspaceStore = useWorkspaceStore();
const headRef = ref<InstanceType<typeof CWorkspaceHead> | null>(null);
const settingsOpen = ref(false);

// ---- frames dropped on the workspace on screen: the one dialog where frames go ----
const placeDialog = usePlaceDialog({
  restore,
  projectOf: sourceOf,
  moved: () => {
    frameStore.clear();
  },
});

/** Frames were carried onto the workspace: from the trash they ask where they go back to, any other frame where it moves. */
function onWorkspaceFrames(ids: readonly FrameId[]): void {
  if (!props.trashSelected) {
    placeDialog.askMove(ids);
    return;
  }
  placeDialog.askRestore(
    ids.map((id) => {
      const frame = cachedFrame(queryClient, orpc, id);
      return {
        id,
        projectId: frame?.projectId,
        deleted: frame?.projectDeleted,
        revivable: frame === undefined ? undefined : revivableName(frame),
      };
    }),
  );
}

// the head takes the drop, open or folded; the presses of the mark and the name are untouched
const headOver = useDropTarget(() => headRef.value?.root, {
  onFrames: onWorkspaceFrames,
  enabled: () => props.workspaceId !== null,
});
/** The popover opens with the name selected: a workspace just made asked for it. */
const focusName = ref(false);
/** What the popover hangs from: the name where the menu was, for another workspace's; else the head's mark. */
const settingsAnchor = computed(() =>
  settingsFor.value !== null ? (headRef.value?.triggerEl ?? null) : (headRef.value?.el ?? null),
);

/** The head's mark was pressed: the popover of the workspace on screen opens or closes. */
function toggleOwnSettings(): void {
  settingsFor.value = null;
  settingsOpen.value = !settingsOpen.value;
}

/**
 * A workspace row's settings button was pressed: that workspace's popover opens under the name, the page keeps its workspace. The menu
 * closes itself right after its action and gives the focus back, so the popover opens two ticks later. With `rename` (the row menu's
 * «Перейменувати») the popover opens with the name selected.
 */
async function openSettingsOf(id: WorkspaceId, rename = false): Promise<void> {
  await nextTick();
  await nextTick();
  settingsFor.value = id;
  focusName.value = rename;
  settingsOpen.value = true;
}
// folding or showing the panel moves the mark from under its popover
watch(
  () => props.collapsed,
  () => {
    settingsOpen.value = false;
  },
);
// a workspace just made through any menu asks for its settings; the panel takes the request when it shows that workspace, once
// its marks are there to hang the popover from
watch(
  () => props.workspaceId,
  (id) => {
    if (id !== null && workspaceStore.takeSettings(id)) {
      settingsFor.value = null;
      focusName.value = true;
      void nextTick()
        .then(() => nextTick())
        .then(() => {
          settingsOpen.value = true;
        });
    }
  },
  { immediate: true },
);
watch(settingsOpen, (isOpen) => {
  if (!isOpen) {
    focusName.value = false;
  }
});
// deleting a project or a workspace is the PC's, and another device's while its right «Видалити назавжди» is on; moving a project's folder stays the PC's
const rights = useRemoteRights();
const mayDelete = computed(() => rights.door('destroy').open);
/** «Видалити простір» is never for the only workspace. */
const canDelete = computed(() => mayDelete.value && lead.value.length > 1);

const deleteDialog = ref<InstanceType<typeof CWorkspaceDelete> | null>(null);

/** The popover's «Видалити простір»: the popover leaves, then the delete dialog asks what becomes of the content (its focus return would take the dialog's, so one tick later). */
async function onRemove(): Promise<void> {
  const target = edited.value;
  settingsOpen.value = false;
  await nextTick();
  await nextTick();
  if (target !== null) {
    deleteDialog.value?.ask(target);
  }
}

/** «Видалити простір» of a workspace's row menu in the dropdown: the delete wizard opens for that workspace, one menu-close later. */
async function askRemove(id: WorkspaceId): Promise<void> {
  await nextTick();
  await nextTick();
  const target = workspaces.data.value?.find((one) => one.id === id);
  if (target !== undefined) {
    deleteDialog.value?.ask(target);
  }
}

/**
 * The workspace is deleted: a move shows where the content went; a purge shows the first remaining workspace, but only when the page
 * was on the deleted one (the user deleting another from its settings button stays where he is).
 */
function onDeleted({ deleted, target, moved }: WorkspaceDeleted): void {
  if (moved || deleted === props.workspaceId) {
    emit('select-workspace', target);
  }
}
const { moveProject } = useWorkspaceActions();

/** Where the open project can go: every other workspace of the user's. */
const moveTargets = computed(() =>
  lead.value.filter((one) => one.id !== menuProject.value?.workspaceId),
);

const entries = computed(() => {
  const project = menuProject.value;
  // a guest on the Wi-Fi may rename, and delete only while its right is on; every project can go, the sandbox too
  const canDelete = mayDelete.value && project !== null;
  return projectMenuEntries({
    canDelete,
    purgeOnly: project !== null && inSession(project),
    moving: moving.value,
    busy:
      project !== null &&
      activeJobs.data.value?.some((job) => job.projectId === project.id) === true,
    pinned: project?.pinnedAt !== undefined,
    ...edgesOf(inWorkspace.value, project?.id),
    moveTargets: moveTargets.value,
    // the folder is a path on the PC; the anonymous session's project lives in the studio's own folder
    canRelocate:
      isLoopbackHost(window.location.hostname) && project !== null && !inSession(project),
  });
});

function openMenu(project: Project, point: PressPoint, byTouch: boolean): void {
  if (deletingId.value === project.id) {
    return;
  }
  menuProject.value = project;
  menuPoint.value = point;
  menuByTouch.value = byTouch;
  menuOpen.value = true;
}

/** A project of the anonymous session: no trash (its delete is always the one for good), no folder of its own. */
function inSession(project: Project): boolean {
  return isAnonymous(workspaces.data.value?.find((one) => one.id === project.workspaceId));
}

/**
 * Deletes a project: to the trash with «Скасувати», or for good after the question (`purge`: Shift+Del, Shift+click on the menu's row, and
 * always for the session's project). A guest's keys do nothing while its right «Видалити назавжди» is off.
 */
function deleteProject(project: Project, purge: boolean): void {
  if (!mayDelete.value) {
    return;
  }
  void (purge || inSession(project) ? askDelete(project) : trashProject(project));
}

/** What a row of the project's menu does with the project it was opened on; the rows that move it to a workspace are `moveTargetOf`'s. */
const PROJECT_ACTIONS: Readonly<
  Partial<Record<string, (project: Project, pick: MenuPick) => void>>
> = {
  rename: (project) => {
    // after the menu has given the focus back, or the field would lose it at once
    requestAnimationFrame(() => {
      list.value?.startRename(project.id);
    });
  },
  // inside the section it is in
  [FIRST_ROW]: (project) => void placeAtEdge(project, 'first'),
  [LAST_ROW]: (project) => void placeAtEdge(project, 'last'),
  pin: (project) => void pinProject(project, true),
  unpin: (project) => void pinProject(project, false),
  [RELOCATE_ROW]: (project) => {
    relocating.value = project;
    // after the menu has closed itself, or its focus return would take the dialog's
    requestAnimationFrame(() => {
      relocateOpen.value = true;
    });
  },
  [DELETE_ROW]: (project, pick) => {
    deleteProject(project, pick.shift);
  },
};

function placeAtEdge(project: Project, edge: 'first' | 'last'): Promise<boolean> {
  return orderProject(
    { id: project.id, pinned: project.pinnedAt !== undefined, to: edge },
    edgeBack(inWorkspace.value, project.id, edge),
  );
}

function onAction(value: string, pick: MenuPick = { shift: false }): void {
  const project = menuProject.value;
  if (project === null) {
    return;
  }
  const target = moveTargetOf(value);
  const to = target === null ? undefined : lead.value.find((one) => one.id === target);
  if (to !== undefined) {
    void moveProject(project, to);
  } else if (target === null) {
    PROJECT_ACTIONS[value]?.(project, pick);
  }
}
</script>

<template>
  <nav
    ref="root"
    class="c-projects-panel"
    :aria-label="w().web.entities.project.collections"
    :data-collapsed="collapsed || undefined"
  >
    <header class="c-projects-panel__head">
      <c-workspace-head
        ref="headRef"
        class="c-projects-panel__workspace"
        data-head-content
        :workspace="workspace"
        :workspaces="lead"
        :settings-open="settingsOpen && settingsFor === null"
        :dropping="headOver"
        :can-delete="canDelete"
        @select="(id) => emit('select-workspace', id)"
        @enter-session="(id) => emit('select', id)"
        @look="toggleOwnSettings"
        @settings="(id) => void openSettingsOf(id)"
        @rename="(id) => void openSettingsOf(id, true)"
        @remove="(id) => void askRemove(id)"
        @menu="settingsOpen = false"
      />
      <c-icon-button
        class="c-projects-panel__toggle"
        icon="sidebar-left"
        :label="
          collapsed
            ? w().web.widgets.cProjectsPanel.toggle.show
            : w().web.widgets.cProjectsPanel.toggle.hide
        "
        :kbd="phone ? undefined : TOGGLE_KEYS"
        @click="emit('toggle')"
      />
      <!-- folded, the head ends in the line that parts it from the gallery's own head -->
      <c-divider
        v-if="collapsed && !phone"
        variant="vertical"
        class="c-projects-panel__separator"
      />
      <c-workspace-look
        v-if="edited !== null && edited.kind !== 'anonymous'"
        v-model:open="settingsOpen"
        :anchor="settingsAnchor"
        :name="edited.name"
        :save="settings.save"
        :taken="settings.taken"
        :icon="edited.icon"
        :color="edited.color"
        :place="placing.place.value"
        :own-place="placing.own.value"
        :rights="placing.rights.value"
        :focus-name="focusName"
        :can-delete="canDelete"
        @pick="settings.pick"
        @place-change="() => void placing.change()"
        @place-reset="() => void placing.reset()"
        @remove="() => void onRemove()"
      />
    </header>
    <c-project-list
      v-show="!collapsed"
      ref="list"
      class="c-projects-panel__list"
      :workspace-id="workspaceId"
      :selected-id="selectedId"
      :favorites-selected="favoritesSelected"
      :trash-selected="trashSelected"
      :favorites-takes="!carriesOnlyStarred"
      :can-add="!moving"
      :busy-id="deletingId"
      :menu-id="menuOpen ? (menuProject?.id ?? null) : null"
      @select="(id) => emit('select', id)"
      @select-favorites="emit('select-favorites')"
      @select-trash="emit('select-trash')"
      @menu="openMenu"
      @frames="onFrames"
      @favorites-frames="(ids) => void footDrops.favorite(ids)"
      @trash-frames="onTrashFrames"
      @delete="deleteProject"
    >
      <template #collections>
        <c-collection-rows
          :workspace-id="workspaceId"
          :selected-id="collectionSelectedId"
          :takes-frames="!trashSelected"
          @select="(id) => emit('select-collection', id)"
        />
      </template>
    </c-project-list>
    <c-menu
      v-model:open="menuOpen"
      mode="action"
      :anchor="menuPoint"
      :by-touch="menuByTouch"
      :entries="entries"
      @action="onAction"
    />
    <c-project-pick
      v-model:open="findOpen"
      :workspace-id="workspaceId"
      :anchor="findPoint"
      :hide="selectedId"
      @pick="(id) => emit('select', id)"
    />
    <c-relocate-dialog v-model:open="relocateOpen" :project="relocating" />
    <c-workspace-delete ref="deleteDialog" @deleted="onDeleted" />
    <c-place-dialog :dialog="placeDialog" />
    <c-confirm
      v-model:open="confirmOpen"
      :title="confirmTitle"
      :confirm-label="purgeLabel()"
      @confirm="() => void confirmDelete()"
    />
  </nav>
</template>

<style lang="sass" scoped>
// the panel itself never scrolls: the head is fixed, the list under it owns the scroller and the pinned foot
.c-projects-panel
  display: flex
  flex-direction: column
  min-height: 0
  +surface(panel)
  +hairline(right)

// folded, the panel is its head row alone, as wide as its content (never wider than the open panel), over the top line's start: no surface, no right
// line, and no line under the row (the toolbar's own line is the one at 52 px, so it is not doubled). It stands on the toolbar's surface
.c-projects-panel[data-collapsed]
  width: max-content
  max-width: size(panel-left)
  background: none
  box-shadow: none
  +surface-context(panel)
  // the phone's line also holds the collection's name (at its phone least width, the toolbar's own), the gallery's «⋯» and the line's right edge: the workspace's name gives way first
  +phone
    max-width: calc(100% - #{size(toolbar-title-min) * .8 + space(4) + space(3) + size(control-md)})

// the head holds a mark box of the head's one height on the shared fixed line (`+panel-head`, `size(panel-head)`), level with the gallery toolbar's
.c-projects-panel__head
  +panel-head

// the phone's head is the same open or folded (the drawer's top and the gallery line's start are one place): the drawer's icon first, then
// the workspace, each as wide as its content, so the row does not move as the drawer opens
.c-projects-panel__head
  +phone
    justify-content: flex-start
    gap: space(2)
    padding-inline: space(4) space(3)

// first in the phone's line, hanging out by its glyph's inset so the glyph stands on the gutter line the logo, the day heads and the tiles keep
.c-projects-panel__toggle
  +phone
    order: -1
    +edge(left)

.c-projects-panel__workspace
  +phone
    flex: 0 1 auto

// folded, the head keeps its items in the open order (the workspace, then the toggle) and its fixed line; between the parts and
// after the separator stands the top line's own gap
.c-projects-panel[data-collapsed] .c-projects-panel__head
  box-shadow: none
  justify-content: flex-start
  gap: space(3)
  padding-inline: space(4) space(3)
  +phone
    gap: space(2)

// open the workspace takes the room the toggle leaves; folded it is as wide as its name (which truncates at the panel's width)
.c-projects-panel[data-collapsed] .c-projects-panel__workspace
  flex: 0 1 auto

// the hairline between the head and the gallery's own head runs the top line's full height, as the top bar's splits do (its 12 px gaps are the head's gap)
.c-projects-panel__separator
  flex: none
  align-self: stretch
  height: auto

// the list takes what the head leaves
.c-projects-panel__list
  flex: 1
  min-height: 0
</style>
