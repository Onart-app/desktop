<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import {
  rowFocusTarget,
  setDrag,
  trackPress,
  useDragKind,
  useDropHold,
  useEdgeScroll,
} from '../../../shared/lib/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CIcon, typeAhead, typedWord } from '../../../shared/ui/index.ts';
import CProjectItem from '../c-project-item/index.vue';
import CProjectNew from '../c-project-new/index.vue';
import CProjectRow from '../c-project-row/index.vue';
import {
  inOrderOf,
  needsMore,
  projectSections,
  RECENT_PAGE,
  sectionLabels,
} from '../project-sections.ts';
import { recalledListScroll, rememberListScroll } from '../list-memory.ts';
import { aimAt, dropSlot, orderCall, placeProject } from '../project-order.ts';
import { useProjects, useWorkspaceProjects } from '../queries.ts';
import { useOrderProject } from '../use-order-project.ts';

import type { FrameId, Project, ProjectEntry, ProjectId, WorkspaceId } from '@onart/contracts';
import type { PressPoint } from '../../../shared/lib/index.ts';
import type { ListKey } from '../project-keys.ts';
import type { RowSpot, Slot } from '../project-order.ts';

const t = () => w().web.entities.project;

/**
 * The left panel's list (ui-controls): the one scroller with the projects in two sections,
 * «Закріплені» (all drawn) and «Колекції» (50 rows, 50 more each time less than a screen is
 * left below the view; the rows are in memory, so there is no spinner), and, under it, the fixed foot (its own pane under a
 * full-width hairline, as the parameters panel's bar is) with «Нова колекція», «Обране», the workspace's collections (the `collections` slot: the panel puts their `li` rows there) and «Кошик», in that order. «Новий
 * проєкт» makes the project at once under a free name and opens that name in its row for typing, selected, as a new collection does;
 * «Кошик» counts the trashed frames of every project; neither view is a project: no rename, no
 * delete, no menu. The section labels show only over rows and only once a project is pinned. The list is
 * the whole column the panel gives it (`flex: 1; min-height: 0`): the scroller has `+custom-scroll` and
 * `+scroll-gutter(space(1))`; the rows' content (icon, name, count) stands on the head's 16 px line, left and right, with or
 * without a bar, the row fill reaching 10 px past it. The foot never scrolls away and shows once the projects are
 * there. A scroller with no height (the collapsed panel,
 * the closed phone drawer) never grows the window; when the scroller's height changes (a resize) the current row, if it was in view, is kept in view. The current project's row is scrolled into view, the window grown to
 * it, when it changed not by a click on a row (a new project, the delete's landing, a reload on an old project); while
 * the scroller has no height that waits. Carrying frames freezes the order (an agent's request cannot move a row from
 * under the pointer). A row says its count from the entry (`0` is not drawn). Only projects show: the conversation `main` is a detail of the backend. Kept live by the event stream: a project added anywhere appears at once.
 * A project row is renamed in place: F2 on the focused row, a double-click, or the panel's menu
 * (`startRename(id)`, exposed) turns its name into a `c-name-field` wearing the row's text, with the count in
 * the field's aside until ✓ takes its place; Enter or ✓ saves, Esc and a click away drop; the focus goes back to
 * the row. A right click or a long press on a project row emits `menu` (the panel owns the menu and the delete's
 * question); `busyId` is the project being deleted, whose name breathes; `menuId` is the project whose menu or sheet
 * is open, whose row stays tinted. Frames the pointer carries can be released onto a project row other than
 * the current one: `frames` carries the project and the ids (the panel moves them).
 */
const props = withDefaults(
  defineProps<{
    /** The project in the route; none in the «Обране» view. */
    selectedId: ProjectId | null;
    /** The «Обране» view is open. */
    favoritesSelected: boolean;
    /** The «Кошик» view is open. */
    trashSelected: boolean;
    /** The workspace whose projects are listed and whose favourites and trashed frames the foot counts; null while it is not known. */
    workspaceId: WorkspaceId | null;
    /** The project a delete is running on. */
    busyId?: ProjectId | null;
    /** The project whose menu or sheet is open. */
    menuId?: ProjectId | null;
    /** The carried frames can still get the star: «Обране» takes them. False when every one has it (the row stays unlit). */
    favoritesTakes?: boolean;
    /** A new project can be made: «Нова колекція» is drawn. False while the gallery moves (the studio refuses every write then). */
    canAdd?: boolean;
  }>(),
  { busyId: null, menuId: null, favoritesTakes: true, canAdd: true },
);
const emit = defineEmits<{
  /** A project row was pressed, or a new project was added. */
  select: [projectId: ProjectId];
  /** «Обране» was pressed. */
  'select-favorites': [];
  /** «Кошик» was pressed. */
  'select-trash': [];
  /** A project row asked for its menu (a right click, the menu key, a long press). */
  menu: [project: Project, point: PressPoint, byTouch: boolean];
  /** Del or Shift+Del (`purge`) on a focused project row: the panel owns the delete. */
  delete: [project: Project, purge: boolean];
  /** Frames carried by the pointer were released onto a project row. */
  frames: [project: Project, ids: FrameId[]];
  /** Frames were released onto «Обране». */
  'favorites-frames': [ids: FrameId[]];
  /** Frames were released onto «Кошик». */
  'trash-frames': [ids: FrameId[]];
}>();

const projects = useProjects();

const scroller = ref<HTMLElement | null>(null);
// the list scrolls by itself while a dragged project rests near its top or bottom edge: the place the user means comes to the pointer
const edgeScroll = useEdgeScroll(() => scroller.value);
/** How many «Колекції» rows are drawn; it only grows in a session (the panel stays mounted). */
const shown = ref(RECENT_PAGE);
const dragKind = useDragKind();
/** The ids in the order they had when frames were picked up; null while nothing is carried. */
const frozenOrder = ref<ProjectId[] | null>(null);
watch(dragKind, (kind) => {
  frozenOrder.value =
    kind === 'frame' ? (projects.data.value ?? []).map((entry) => entry.id) : null;
});
/** The projects of the workspace on screen, in the studio's panel order (none while the workspace is not known). */
const inWorkspace = useWorkspaceProjects(() => props.workspaceId);
/** The studio's order, held while frames are carried or a project is dragged (an agent's request cannot move a row from under the pointer). */
const held = computed(() => {
  const list = inWorkspace.value;
  return frozenOrder.value === null ? list : inOrderOf(list, frozenOrder.value);
});

// ---- the project drag: the rows part at once, a drop in «Закріплені» pins, a right click or Esc cancels ----
/**
 * The project dragged, the place its row stands in, whether the pointer aims at a first pin (`pin`: the row's place and the
 * aim are two facts; the pin is made at the drop) and whether it was let go (its place is held until the list shows it).
 */
const dragging = ref<{ id: ProjectId; slot: Slot; pin: boolean; dropped: boolean } | null>(null);
/** A drag is on. */
const dragLive = computed(() => dragging.value !== null && !dragging.value.dropped);
const hasPins = computed(() => held.value.some((entry) => entry.pinnedAt !== undefined));
/** Both sections show during a drag with pins, each a place to drop; with none the list gains nothing until the drop. */
const zoneOpen = computed(() => dragLive.value && hasPins.value);
/** What the panel lists: the held order with the dragged project at the place it hangs over. */
const ordered = computed(() => {
  const drag = dragging.value;
  return drag === null ? held.value : placeProject(held.value, drag.id, drag.slot);
});
/** What the foot's two rows count; none until the workspace is known. */
const favoritesCount = computed(() =>
  props.workspaceId === null
    ? undefined
    : { favorite: true as const, workspaceId: props.workspaceId },
);
const trashCount = computed(() =>
  props.workspaceId === null
    ? undefined
    : { trashed: true as const, workspaceId: props.workspaceId },
);
const sections = computed(() => projectSections(ordered.value, shown.value));
/** The sections that have rows, each with the label it wears (none while nothing is pinned). */
const groups = computed(() => {
  const labels = sectionLabels(sections.value, zoneOpen.value);
  const make = (key: string, label: string | null, rows: ProjectEntry[]) => ({
    key,
    label,
    rows,
    // a section wears its label as its name; with no label (nothing pinned) the list is «Колекції»
    labelledby: label === null ? undefined : `projects-label-${key}`,
    name: label === null ? t().collections : undefined,
  });
  return [
    make('pinned', labels.pinned ? t().pinned : null, sections.value.pinned),
    make('recent', labels.recent ? t().collections : null, sections.value.recent),
  ].filter((group) => group.rows.length > 0 || zoneOpen.value);
});

/** Draws 50 more recent rows when less than a screen is left below the view; the watch below asks again after each growth. */
function grow(): void {
  const el = scroller.value;
  if (
    el !== null &&
    sections.value.more &&
    needsMore(el.scrollTop, el.clientHeight, el.scrollHeight)
  ) {
    shown.value += RECENT_PAGE;
  }
}
watch([shown, () => sections.value.recentTotal], grow, { flush: 'post' });

const orderProject = useOrderProject();
/** Where the pointer is, for a scroll under it. */
let pointerY = 0;

/** The rows as they stand now (the layout's, not a glide's) and where the second section begins, in the scroller's own coordinates. */
function measureRows(el: HTMLElement): { rows: RowSpot[]; boundary: number } {
  const rows = [...el.querySelectorAll<HTMLElement>('[data-project-id]')].flatMap((row) => {
    const item = row.closest('li');
    const group = row.closest<HTMLElement>('[data-group]');
    return item === null || group === null
      ? []
      : [
          {
            id: row.dataset.projectId as ProjectId,
            pinned: group.dataset.group === 'pinned',
            middle: item.offsetTop + item.offsetHeight / 2,
          },
        ];
  });
  const recent = el.querySelector<HTMLElement>('[data-group="recent"]');
  return { rows, boundary: recent?.offsetTop ?? Infinity };
}

/** Moves the dragged project to the place under the pointer and notes whether it aims at the pin; the rows of the list part (`TransitionGroup`). */
function follow(): void {
  const el = scroller.value;
  const drag = dragging.value;
  if (el === null || drag === null || drag.dropped) {
    return;
  }
  const { slot, pin } = aimAt(
    measureRows(el),
    pointerY - el.getBoundingClientRect().top + el.scrollTop,
    drag.id,
    hasPins.value,
  );
  if (slot.pinned !== drag.slot.pinned || slot.index !== drag.slot.index || pin !== drag.pin) {
    dragging.value = { ...drag, slot, pin };
  }
}

/** Puts the list back in the studio's hands. */
function settle(): void {
  dragging.value = null;
  frozenOrder.value = null;
}
const dropHold = useDropHold(() => projects.data.value, settle);

/** The press became a drag: a place still held gives way, the order freezes and the project hangs where it stands. */
function liftProject(id: ProjectId): void {
  dropHold.cancel();
  frozenOrder.value = (projects.data.value ?? []).map((entry) => entry.id);
  const spot = measureRows(scroller.value ?? document.body).rows.find((row) => row.id === id);
  dragging.value = {
    id,
    slot: { pinned: spot?.pinned ?? false, index: 0 },
    pin: false,
    dropped: false,
  };
  setDrag('carry');
}

/**
 * A mouse press on a project row may become a drag: past the slop the order freezes and the project follows the
 * pointer's place in the list (with no pinned project the list gains nothing: above the first row the project stands first and wears
 * an outline, the pin made by the drop; a drop on the first row puts the project first, unpinned); letting go sends
 * `projects.order` (into «Закріплені» it pins, out of it unpins) and holds the place
 * until the list shows it; Esc, a right click and a blur put it back. A finger keeps the menu's «На початок» / «У кінець».
 */
function startDrag(project: ProjectEntry, event: PointerEvent): void {
  if (event.pointerType !== 'mouse' || event.button !== 0 || dragLive.value) {
    return;
  }
  const id = project.id;
  trackPress(event, {
    onMove: (next) => {
      if (dragging.value?.id !== id || dragging.value.dropped) {
        liftProject(id);
      }
      pointerY = next.clientY;
      edgeScroll.aim(next.clientX, next.clientY);
      follow();
    },
    onEnd: ({ how, moved }) => {
      edgeScroll.stop();
      // a plain click: a place still held stays held
      if (!moved) {
        return;
      }
      setDrag(null);
      const drag = dragging.value;
      if (drag === null || how !== 'up') {
        settle();
        return;
      }
      // a release while aiming at the pin lands first in «Закріплені»: the groups come with the hold
      const slot = dropSlot(drag);
      const landed = placeProject(held.value, id, slot);
      const call = orderCall(held.value, landed, id);
      if (call === undefined) {
        settle();
        return;
      }
      // the place is held until the studio's list shows it (or refuses)
      dragging.value = { ...drag, slot, pin: false, dropped: true };
      dropHold.start(orderProject(call, orderCall(landed, held.value, id)));
    },
  });
}

/** The project a row click selected: its selection is under the pointer already and needs no reveal. */
let clicked: ProjectId | null = null;
/** The current project must be brought into view as soon as the scroller has a height. */
let pendingReveal = true;

function onRowSelect(id: ProjectId): void {
  clicked = id === props.selectedId ? null : id;
  emit('select', id);
}

/** The list must go back to the place it was left at (it was mounted again, or the workspace came back) as soon as its rows are drawn. */
let pendingRestore = true;

/** Puts the scroller back where this workspace's list was left, once; nothing to put back leaves it alone. */
function restoreScroll(): void {
  const el = scroller.value;
  if (!pendingRestore || el === null || el.clientHeight === 0 || ordered.value.length === 0) {
    return;
  }
  pendingRestore = false;
  const top = recalledListScroll(props.workspaceId);
  if (top !== undefined) {
    el.scrollTop = top;
  }
}

/** Scrolls the current project's row into view (growing the window to it first) once the scroller has a height. */
async function reveal(): Promise<void> {
  const el = scroller.value;
  const id = props.selectedId;
  restoreScroll();
  if (!pendingReveal) {
    return;
  }
  if (id === null) {
    pendingReveal = false;
    return;
  }
  if (el === null || projects.data.value === undefined || el.clientHeight === 0) {
    return;
  }
  const at = ordered.value
    .filter((entry) => entry.pinnedAt === undefined)
    .findIndex((entry) => entry.id === id);
  if (at >= shown.value) {
    shown.value = at + 1;
    await nextTick();
  }
  const row = el.querySelector(`[data-project-id="${id}"]`);
  if (row === null) {
    // the rows are not drawn yet (the workspace is not known, the list is still filling): stay pending, the next change of the list shows it
    return;
  }
  pendingReveal = false;
  row.scrollIntoView?.({ block: 'nearest' });
  currentInView = currentVisible();
}

/** The current project's row is fully inside the scroller's view right now. */
function currentVisible(): boolean {
  const el = scroller.value;
  const row = el?.querySelector(`[data-project-id="${props.selectedId ?? ''}"]`);
  if (el === null || el === undefined || row === null || row === undefined) {
    return false;
  }
  const box = el.getBoundingClientRect();
  const at = row.getBoundingClientRect();
  return at.top >= box.top && at.bottom <= box.bottom;
}

/** The current row was in view before the scroller changed height: it is kept in view when it does (a resize, a tablet). */
let currentInView = false;

function keepCurrentInView(): void {
  const row = scroller.value?.querySelector(`[data-project-id="${props.selectedId ?? ''}"]`);
  if (currentInView && row !== null && row !== undefined && !currentVisible()) {
    row.scrollIntoView?.({ block: 'nearest' });
  }
  currentInView = currentVisible();
}

/** Scrolling by hand: the current row's visibility is remembered and the window grows near the end. */
function onScroll(): void {
  currentInView = currentVisible();
  grow();
  // a still pointer is over other rows now
  follow();
}

watch(
  () => props.selectedId,
  (id) => {
    if (id !== null && id === clicked) {
      clicked = null;
      return;
    }
    pendingReveal = true;
    void reveal();
  },
  { flush: 'post' },
);
// the list of the workspace that leaves is noted before its rows go; the one that comes is put back where it was left
watch(
  () => props.workspaceId,
  (_next, previous) => {
    if (scroller.value !== null) {
      rememberListScroll(previous, scroller.value.scrollTop);
    }
  },
  { flush: 'pre' },
);
watch(
  () => props.workspaceId,
  () => {
    pendingRestore = true;
    void reveal();
  },
  { flush: 'post' },
);
watch([() => projects.data.value, ordered, shown], () => void reveal(), { flush: 'post' });

let observer: ResizeObserver | undefined;
onMounted(() => {
  if (scroller.value !== null && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => {
      grow();
      void reveal();
      keepCurrentInView();
    });
    observer.observe(scroller.value);
  }
  void reveal();
});
onBeforeUnmount(() => {
  observer?.disconnect();
  if (scroller.value !== null) {
    rememberListScroll(props.workspaceId, scroller.value.scrollTop);
  }
});

// ---- the cursor: one Tab reaches the list, the arrows, Home, End and letters walk its rows (a roving tab stop) ----
/** The project the cursor stands on: the last row that took the focus, else the open project, else the first row. */
const cursorId = ref<ProjectId | null>(null);
/** The rows in the order they stand in the list (the pinned, then the others), drawn or not. */
const walkRows = computed(() => [
  ...ordered.value.filter((entry) => entry.pinnedAt !== undefined),
  ...ordered.value.filter((entry) => entry.pinnedAt === undefined),
]);
/** The one row that takes a Tab. */
const stopId = computed<ProjectId | null>(() => {
  const ids = walkRows.value.map((entry) => entry.id);
  const wanted = [cursorId.value, props.selectedId].find((id) => id !== null && ids.includes(id));
  return wanted ?? ids[0] ?? null;
});
const typed = typedWord();

/** Focuses project `id`, drawing its row first when it waits beyond the rows shown. */
async function focusRow(id: ProjectId): Promise<void> {
  const unpinned = walkRows.value.filter((entry) => entry.pinnedAt === undefined);
  const at = unpinned.findIndex((entry) => entry.id === id);
  if (at >= shown.value) {
    shown.value = at + 1;
    await nextTick();
  }
  const row = scroller.value?.querySelector<HTMLElement>(`[data-project-id="${id}"]`);
  row?.focus({ preventScroll: true });
  row?.scrollIntoView?.({ block: 'nearest' });
}

/** A walking key on the row of project `from`: the cursor goes to the row it names. */
function walk(from: ProjectId, key: ListKey): void {
  const rows = walkRows.value;
  const here = rows.findIndex((entry) => entry.id === from);
  const to =
    key.kind === 'move'
      ? rowFocusTarget(key.move, here, rows.length)
      : typeAhead(
          rows.map((entry) => entry.name),
          here,
          typed(key.letter, performance.now()),
        );
  const target = to === null || to < 0 ? undefined : rows[to];
  if (target !== undefined) {
    void focusRow(target.id);
  }
}

const renamingId = ref<ProjectId | null>(null);
/** The projects are there: the foot (and its divider) shows. */
const ready = computed(() => !projects.isPending.value && !projects.isError.value);

/** Turns the name of project `id` into its field (the panel's menu calls it). */
function startRename(id: ProjectId): void {
  renamingId.value = id;
}

/** A project was just made: the page opens it and its name is open for typing, selected, as a new collection's is. */
function onCreated(id: ProjectId): void {
  emit('select', id);
  startRename(id);
}

/** An edit ended: the row goes back to a button and takes the focus the field had. */
async function endRename(id: ProjectId): Promise<void> {
  renamingId.value = null;
  await nextTick();
  document.querySelector<HTMLElement>(`[data-project-id="${id}"]`)?.focus({ preventScroll: true });
}

defineExpose({ startRename });
</script>

<template>
  <section class="c-project-list" :aria-label="t().collections">
    <div
      ref="scroller"
      class="c-project-list__scroll"
      data-testid="projects-scroll"
      @scroll.passive="onScroll"
    >
      <p
        v-if="projects.isPending.value"
        class="c-project-list__note"
        data-testid="projects-loading"
      >
        {{ t().loading }}
      </p>
      <div
        v-else-if="projects.isError.value"
        class="c-project-list__error"
        role="alert"
        data-testid="projects-error"
      >
        <p class="c-project-list__note c-project-list__note_danger">
          <c-icon class="c-project-list__alert" name="alert" />
          {{ t().loadFailed }}
        </p>
        <button class="c-project-list__retry" type="button" @click="() => void projects.refetch()">
          {{ t().retry }}
        </button>
      </div>
      <div v-else data-testid="projects">
        <div
          v-for="group in groups"
          :key="group.key"
          class="c-project-list__group"
          :data-group="group.key"
        >
          <!-- «Колекції» comes with the first pin while the rows pass over it: it fades in as they clear it (no `appear`:
               a group mounted with its label, «Закріплені», stands at once; a label leaving goes at once) -->
          <transition name="c-project-list-label">
            <h3 v-if="group.label !== null" :id="group.labelledby" class="c-project-list__label">
              {{ group.label }}
            </h3>
          </transition>
          <!-- the rows part with a glide when a dragged project takes another place; a row leaves and enters at once
               (`:css="false"`: a leaving row waiting for the glide stood twice, and its going jerked the rows below) -->
          <transition-group
            tag="ul"
            :css="false"
            move-class="c-project-list__moving"
            class="c-project-list__items"
            :data-testid="`projects-${group.key}`"
            :aria-labelledby="group.labelledby"
            :aria-label="group.name"
          >
            <li v-for="project in group.rows" :key="project.id">
              <c-project-item
                :project="project"
                :current="project.id === selectedId"
                :busy="project.id === busyId"
                :renaming="project.id === renamingId"
                :menu-open="project.id === menuId"
                :dragged="project.id === dragging?.id"
                :aimed="project.id === dragging?.id && dragging.pin"
                :tabindex="project.id === stopId ? 0 : -1"
                @focusin="cursorId = project.id"
                @walk="(key) => walk(project.id, key)"
                @select="onRowSelect(project.id)"
                @menu="(point, byTouch) => emit('menu', project, point, byTouch)"
                @frames="(ids) => emit('frames', project, ids)"
                @delete="(purge) => emit('delete', project, purge)"
                @press="(event) => startDrag(project, event)"
                @rename="startRename(project.id)"
                @done="() => void endRename(project.id)"
              />
            </li>
            <!-- an empty section while a project is dragged: the place to drop it -->
            <li v-if="group.rows.length === 0" key="slot" class="c-project-list__slot" />
          </transition-group>
        </div>
      </div>
    </div>
    <footer v-if="ready" class="c-project-list__foot" data-testid="projects-foot">
      <ul class="c-project-list__items">
        <li v-if="canAdd">
          <c-project-new :workspace-id="workspaceId" @created="onCreated" />
        </li>
        <!-- «Обране» and «Кошик» take carried frames, as a project row does; the view they are already in takes none, and frames of the
             trash take neither (they can only be restored) -->
        <li>
          <c-project-row
            icon="favorite"
            :label="t().favorites"
            :count-of="favoritesCount"
            :current="favoritesSelected"
            :takes-frames="favoritesTakes && !favoritesSelected && !trashSelected"
            data-testid="favorites"
            @click="emit('select-favorites')"
            @frames="(ids) => emit('favorites-frames', ids)"
          />
        </li>
        <!-- the collections of the workspace: `li` rows of the panel, which owns them; at most a few, the foot never scrolls -->
        <slot name="collections" />
        <li>
          <c-project-row
            icon="trash"
            :label="t().trash"
            :count-of="trashCount"
            :current="trashSelected"
            :takes-frames="!trashSelected"
            data-testid="trash"
            @click="emit('select-trash')"
            @frames="(ids) => emit('trash-frames', ids)"
          />
        </li>
      </ul>
    </footer>
  </section>
</template>

<style lang="sass" scoped>
// the whole column the panel gives the list: the scroller takes what the foot leaves
.c-project-list
  display: flex
  flex-direction: column
  min-height: 0

// the panel's one scroller: 8 px under the head's hairline. The rows' CONTENT (icon, name, count) stands on the head's
// 16 px line, left and right (with or without a bar): a row's own 12 px padding sits inside its fill, so the fill starts
// at 4 px and may reach past the line
.c-project-list__scroll
  // a revealed row stops one row-and-a-label short of the edge, so its section label shows above it
  scroll-padding-block: space(10) space(2)
  flex: 1
  min-height: 0
  padding: space(2) 0 space(1) space(1)
  overflow-y: auto
  // the rows are measured from it (`offsetTop`) while a project is dragged; they part under a still pointer, so the browser must
  // not re-anchor the scroll to a row that moved
  position: relative
  overflow-anchor: none
  +custom-scroll
  +scroll-gutter(space(1))

// the rows part with a glide (a dragged project took another place)
.c-project-list__moving
  +glide(transform, slow)

// an empty section while a project is dragged: one row of room, lit quietly, to drop it in
.c-project-list__slot
  height: size(control-sm)
  +squircle(sm)
  background: var(--row-hover)

// a section label (the queue popover's heads are the same mixin); the second section starts 12 px below the first
.c-project-list__label
  +list-head(space(3))

// «Колекції» fades in once the gliding rows have cleared it (the glide's length is the delay); it only enters, so a label leaving
// has no transition and goes at once; reduced motion shows it at once
.c-project-list-label-enter-from
  opacity: 0

.c-project-list-label-enter-active
  +glide(opacity, base)
  transition-delay: dur(slow)
  +reduced-motion
    transition-delay: dur(none)

.c-project-list__group:not(:first-child)
  margin-top: space(3)

// its own fixed pane under the scroller, split from the list by a full-width hairline as the parameters panel's bar is
// (`c-params-panel__bar`); its rows' content stands on the same 16 px line as the list's
.c-project-list__foot
  flex: none
  padding: space(2) space(1) space(3)
  // the list above holds a scrollbar's gutter: the rows end at one x in both panes
  +scroll-gutter-match(space(1))
  +hairline(top)

.c-project-list__items
  display: flex
  flex-direction: column
  gap: space(.5)

.c-project-list__note
  padding: 0 space(3)
  +text(label)

// a failure: the alert icon in the danger tone beside the plain note (red never colours text)
.c-project-list__note_danger
  display: flex
  align-items: center
  gap: space(2)

.c-project-list__alert
  +alert-icon

.c-project-list__retry
  height: size(control-sm)
  padding: 0 space(3)
  +squircle(sm)
  +text(label, 1)
  +transition(background-color)
  +hover-layer
</style>
