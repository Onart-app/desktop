<script setup lang="ts">
import { useQueryClient } from '@tanstack/vue-query';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { useFrameStore } from '../../entities/frame/index.ts';
import { useOtherModelChoices } from '../../features/compose/index.ts';
import { useProjects, useProjectScope, useScopeAnonymous } from '../../entities/project/index.ts';
import {
  CCollectMenu,
  CMovePick,
  CPlaceDialog,
  CSheetViewer,
  COtherModelMenu,
  CUpscaleMenu,
  useCollectionView,
  frameActionWords,
  useOrderFrames,
} from '../../features/frame-actions/index.ts';
import { useBackendLost, useStudioApi } from '../../shared/api/index.ts';
import {
  isLoopbackHost,
  PHONE_QUERY,
  projectName,
  TOUCH_QUERY,
  useDragKind,
  useMediaQuery,
} from '../../shared/lib/index.ts';
import {
  CButton,
  CConfirm,
  CDropZone,
  CEmptyState,
  CMenu,
  setToastAnchor,
} from '../../shared/ui/index.ts';
import CGalleryAddDoor from './c-gallery-add-door/index.vue';
import CGalleryEmptyStep from './c-gallery-empty-step/index.vue';
import CGalleryDayHead from './c-gallery-day-head/index.vue';
import CGalleryGroupHead from './c-gallery-group-head/index.vue';
import CGalleryNote from './c-gallery-note/index.vue';
import CGalleryRow from './c-gallery-row/index.vue';
import CGallerySelectionBar from './c-gallery-selection-bar/index.vue';
import CGalleryToolbar from './c-gallery-toolbar/index.vue';
import { useGalleryData } from './gallery-data.ts';
import { useFlip } from './flip.ts';
import { isClamped } from './note-layout.ts';
import { provideTileFacts } from './tile-facts.ts';
import { useGalleryActs } from './use-gallery-acts.ts';
import { useGalleryCuts } from './use-gallery-cuts.ts';
import { useGalleryCursor } from './use-gallery-cursor.ts';
import { useGalleryFlow } from './use-gallery-flow.ts';
import { useGalleryHeads } from './use-gallery-heads.ts';
import { useGalleryImport } from './use-gallery-import.ts';
import { useGalleryKeys } from './use-gallery-keys.ts';
import { useGalleryMenus } from './use-gallery-menus.ts';
import { useGalleryReveal } from './use-gallery-reveal.ts';
import { useGallerySays } from './use-gallery-says.ts';
import { usePendingTiles } from './use-pending-tiles.ts';
import { useReorder } from './use-reorder.ts';
import { useTileGestures } from './use-tile-gestures.ts';
import { useGalleryView } from './view-store.ts';

import type { ModelId, Project, UpscaleSize } from '@onart/contracts';

/** How many grey tiles stand in for the frames while the first page is on its way. */
const GHOSTS = 24;
/** «Видалити назавжди»: the frame menu's own words for it. */
const purgeLabel = (): string => frameActionWords('purge').label;

/** The gallery's words, read while drawing. */
const t = () => w().web.widgets.cGallery;

/**
 * The gallery: the middle of the studio. Frames sit in rows, every frame in its own proportions, drawn virtually (only the
 * rows near the view are in the DOM) and loaded by cursor as the user scrolls, the next page one screen
 * ahead. Jobs that wait or run come first with their progress. «Групувати за запитом» puts the frames
 * under the request that made them; the vote filter shows every frame («Усі»), all but the disliked («Усі + Вподобані»), the liked ones or the disliked ones. Click selects, Ctrl+click
 * toggles, Shift+click takes a range, Ctrl+A takes all, Esc or a click on an empty place clears; a finger taps to open and long-presses to select, then taps to add or remove (`touchIntent`, the bar shows from the first frame);
 * the selection lives in the frame store (`entities/frame`) where the parameters panel and the preview
 * read it. The right-click menu, the keys (Пробіл, R, T, E, V, D, 2, B, P, O, Del, Ctrl+Shift+S, Ctrl+C …)
 * and the selection bar act on the selection, or on the tile under the pointer when nothing is
 * selected. Dragging a tile carries the frame ids (the whole selection when the tile is in it).
 * «Кошик» (the trash view) shows the trashed frames of every project: the tiles, the menu and the selection bar put
 * frames back or — on the PC only — delete them for good, after one confirmation («Очистити кошик» asks the same for all).
 * One control floats at the bottom at a time: the white square «Додати зображення» in the bottom right corner (level with «Згенерувати»), or the selection bar at the bottom centre while frames are selected; the empty collection has the white button in its empty state instead, and the toasts stand on the gallery's centre.
 * The `lead` slot is the toolbar's: the page puts the anonymous session's head there. `showCount` puts the bare count beside the name (the page asks where the panel's row does not say it), `chooser` draws the collection chooser after it and says `choose` with its button.

 * The script only wires its parts, one file each: the geometry (`use-gallery-flow`), the cursor and the arrows
 * (`use-gallery-cursor`), the keys (`use-gallery-keys`), the acts on frames and the questions they ask (`use-gallery-acts`), the
 * frame menu (`use-gallery-menus`), the tiles of waiting jobs (`use-pending-tiles`), the pointer and the finger on a tile
 * (`use-tile-gestures`), the ways the rest of the studio points at a tile (`use-gallery-reveal`), own pictures
 * (`use-gallery-import`), the words of the toolbar and of the empty views (`use-gallery-says`) and the cuts made and
 * what they leave (`use-gallery-cuts`: what the toolbar can draw, the way out of an empty view).
 */
const store = useFrameStore();
const view = useGalleryView();
const scope = useProjectScope();
// the anonymous session: frames are kept by moving them into a project, and there is no Explorer to show them in
const anonymous = useScopeAnonymous();
/** The project a file drop lands in, as the window names it (the session's project and a seed read the tree's word). */
/** The loading skeleton's cell: a row high and one and a half rows wide. */
const ghost = computed(() => ({
  height: `${String(view.rowHeight)}px`,
  width: `${String(view.rowHeight * 1.5)}px`,
}));

const dropSub = computed(() =>
  scope.project.value === null ? undefined : projectName(scope.project.value),
);
const data = useGalleryData();
// a collection's view and the list «До добірки…»
const collect = useCollectionView();
const touch = useMediaQuery(TOUCH_QUERY);
const phone = useMediaQuery(PHONE_QUERY);
provideTileFacts();

const trashView = data.trash;
// a single project's view: not «Обране», the trash or a collection
const projectView = computed(
  () => !scope.favorites.value && !trashView.value && collect.id.value === null,
);

// ---- a project whose folder is gone ----
defineProps<{
  /** The bare count stands beside the name (the page asks it where the panel's row does not say it). */
  showCount?: boolean;
  /** The collection chooser is drawn after the name (the panel is folded). */
  chooser?: boolean;
}>();
const emit = defineEmits<{
  /** The chooser after the name was pressed: the page lists the workspace's collections from the button. */
  choose: [anchor: HTMLElement];
  /** «Змінити теку…» was pressed on the line under the head: the page opens the folder dialog for this project. */
  relocate: [project: Project];
}>();
const projectList = useProjects();
const lostProject = computed(() => {
  const entry = projectList.data.value?.find((one) => one.id === scope.projectId.value);
  return projectView.value && !anonymous.value && entry?.folderMissing === true ? entry : null;
});
// the folder is a path on the PC: the head's icon shows the loss everywhere and the way out on the PC only
const canRelocate = isLoopbackHost(window.location.hostname);
// a lost mark may be a minute old (the studio caches it): opening the project asks the list again, once per opening
const { orpc } = useStudioApi();
const queryClient = useQueryClient();
watch(
  () => lostProject.value?.id,
  (id) => {
    if (id !== undefined) {
      void queryClient.invalidateQueries({ queryKey: orpc.projects.key() });
    }
  },
  { immediate: true },
);

// ---- the floating bars: one at a time over the pictures ----
const crowd = computed(() => store.selected.length > 1);
// a finger is building a selection (`store.selecting`): the bar shows from the first frame
const selectionBarShown = computed(() => crowd.value || store.selecting);
// the selection bar while several frames are selected, else the square «Додати зображення» in the corner; an empty collection has
// the white button in its empty state instead, so no door floats over nothing
const emptyView = computed(() => sections.value.length === 0);
// the backend does not answer (the event stream is trying to come back): the doors that send files stand grey
const offline = useBackendLost();
const addDoorShown = computed(
  () => data.addDoor.value && !selectionBarShown.value && !emptyView.value,
);
// one room after the last row for both, so selecting moves nothing
const barShown = computed(() => selectionBarShown.value || addDoorShown.value);
// while files are dragged over the window the drop overlay («Додати в галерею») is the one target: the floating control steps aside
// (opacity, no layout) and takes no events, so a file released over where it stands lands on the overlay
const dragKind = useDragKind();
const barAway = computed(() => dragKind.value === 'file');

// a toast stands on the gallery's centre, which is not the window's with a panel open (the selection bar's axis too)
const galleryRoot = ref<HTMLElement | null>(null);
function placeToasts(): void {
  const box = galleryRoot.value?.getBoundingClientRect();
  setToastAnchor(box !== undefined && box.width > 0 ? box.left + box.width / 2 : null);
}

// ---- the project's own order: a carried block may be put elsewhere; the tiles drawn are the reorder's ----
const orderFrames = useOrderFrames();
const reorder = useReorder({
  live: () => data.sections.value,
  hitAt: (point) => geometry.tileUnder(point),
  commit: (step) => orderFrames([step]),
  animate: (change) => {
    flip.animate(change);
  },
});
/** What the gallery draws and lays out: the studio's sections, frozen and with the block moved while a carry reorders. */
const sections = reorder.sections;

// ---- geometry: the scroll area, laid out into rows and cut to what is in view ----
const geometry = useGalleryFlow({
  sections,
  paging: {
    hasNext: data.hasNext,
    loadingNext: data.loadingNext,
    failed: data.failed,
    carrying: reorder.carrying,
    fetchNext: data.fetchNext,
  },
  restartOn: [
    scope.projectId,
    scope.favorites,
    collect.id,
    trashView,
    data.grouped,
    () => view.filter,
    () => view.author,
  ],
  onResize: placeToasts,
  onMoved: reorder.recheck,
});
const {
  scroller,
  canvas,
  width,
  ratio,
  flow,
  shown,
  ruledNotes,
  dayHeaded,
  expandedNotes,
  toggleNote,
  onScroll,
  reveal,
  showNote,
  spotWhere,
  stepRows,
} = geometry;
// the tiles glide to the boxes a reorder gives them; nothing else (a resize, a new page) does
const flip = useFlip(scroller, flow);

// ---- selection state shared with the panel and the preview ----
const cursor = useGalleryCursor({ sections, flow, reveal, spotWhere, touch });
const { tabKey } = cursor;
function cursorTo(key: string): void {
  cursor.cursorKey.value = key;
}

// ---- acts on frames, the right-click menu and the tiles of waiting jobs ----
const acts = useGalleryActs({
  sections,
  data,
  collect,
  projectView,
  orderFrames,
  onDeleted: cursor.leaveDeleted,
});
const {
  run,
  canPurge,
  relocation,
  purgeOpen,
  purgeTitle,
  emptiable,
  deleteForGood,
  askEmptyTrash,
} = acts;
// «Збільшити…»: the second menu asks the sizes of the frames it was opened for, and a pick runs on those frames
const { upscaleAsk } = acts;
const upscaleSizes = computed(() =>
  (upscaleAsk.asked.value?.ids ?? []).map((id) => acts.framesById.value.get(id)),
);
// «Той самий кадр на іншій моделі»: the models it offers for the frame it was opened for, and a pick asks that frame on the model
const { otherModelAsk } = acts;
const otherModelChoices = useOtherModelChoices(() => otherModelAsk.asked.value?.ids[0]);
function onOtherModelPick(model: ModelId): void {
  const id = otherModelAsk.asked.value?.ids[0];
  if (id !== undefined) {
    acts.onModel(id, model);
  }
}
function onUpscalePick(size: UpscaleSize): void {
  acts.upscaleTo(upscaleAsk.asked.value?.ids ?? [], size);
}
// a group's head: a press selects the request, a right click offers its prompt
const heads = useGalleryHeads(sections);
const menus = useGalleryMenus({
  sections,
  framesById: acts.framesById,
  collect,
  trash: trashView,
  canOrder: acts.canOrder,
  canPurge,
  run,
  refusalsOf: acts.refusalsOf,
  collectAt: acts.collectAt,
  phone,
  touch,
  cursorTo,
});
const {
  open: menuOpen,
  point: menuPoint,
  byTouch: menuByTouch,
  entries: menuEntries,
  allLiked,
  allDisliked,
  allFavorite,
  canRerun,
  canRef,
  held,
  onMenu,
  onBarMenu,
  onBarCollect,
  onMenuAction,
} = menus;
const pending = usePendingTiles({ data, phone, touch });
const {
  menuOpen: pendingMenuOpen,
  menuPoint: pendingMenuPoint,
  menuByTouch: pendingMenuByTouch,
  menuEntries: pendingMenuEntries,
  cancel: cancelPending,
  skip: skipPending,
  onHover: onPendingHover,
  onMenu: onPendingMenu,
  onMenuAction: onPendingMenuAction,
} = pending;

// ---- keys, pointer and finger ----
const toolbar = ref<InstanceType<typeof CGalleryToolbar> | null>(null);
const { keyIsElsewhere } = useGalleryKeys({
  root: galleryRoot,
  scroller,
  trash: trashView,
  canPurge,
  shiftForGood: acts.shiftForGood,
  run,
  moveCursor: cursor.moveCursor,
  jumpCursor: cursor.jumpCursor,
  stepRows,
  pendingKey: pending.key,
  menuOpen: () => menuOpen.value || pendingMenuOpen.value,
  // a project with no frame has nothing to search
  openSearch: () => {
    if (!bare.value) {
      void toolbar.value?.openSearch();
    }
  },
});
const { onPick, onTouch, onHover, runOn, onScrollerClick, onCarry } = useTileGestures({
  scroller,
  reorder,
  canOrder: acts.canOrder,
  run,
  cursorTo,
});

// ---- own pictures, and the ways the rest of the studio points at a tile ----
const { importing, pickFiles, onDropFiles } = useGalleryImport({
  flow,
  spotWhere,
  reveal,
  keyIsElsewhere,
});
const { pulseNote } = useGalleryReveal({
  data,
  flow,
  spotWhere,
  reveal,
  showNote,
  cursorTo,
  touch,
});

// ---- what the toolbar and the empty views say ----
const {
  title,
  count,
  rename,
  taken,
  emptyIcon,
  emptyText,
  emptyKeys,
  emptyHint,
  emptyStep,
  emptyStepHint,
  dropKinds,
} = useGallerySays({ data, collect, trashed: acts.trashed, projectView, phone });

const { authors, bare, voteCounts, cutInForce, showAll } = useGalleryCuts({
  data,
  projectView,
});

onMounted(placeToasts);

onBeforeUnmount(() => {
  setToastAnchor(null);
  store.clear();
  store.setHovered(null);
  store.setOrder([]);
});
</script>

<template>
  <div ref="galleryRoot" class="c-gallery" :aria-busy="data.loading.value">
    <c-gallery-toolbar
      ref="toolbar"
      v-model:filter="view.filter"
      v-model:searching="view.searching"
      v-model:search="view.search"
      v-model:author="view.author"
      v-model:grouped="view.grouped"
      v-model:row-height="view.rowHeight"
      class="c-gallery__toolbar"
      :title="title"
      :anonymous="anonymous"
      :count="showCount === true ? count : ''"
      :chooser="chooser"
      :rename="rename"
      :taken="taken"
      :project-view="projectView"
      :emptiable="emptiable"
      :authors="authors"
      :bare="bare"
      :lost="lostProject !== null"
      :can-relocate="canRelocate"
      :vote-counts="voteCounts"
      @choose="(anchor) => emit('choose', anchor)"
      @relocate="lostProject !== null && emit('relocate', lostProject)"
      @empty="askEmptyTrash"
      @step="stepRows"
    >
      <template v-if="$slots.lead" #lead>
        <slot name="lead" />
      </template>
    </c-gallery-toolbar>
    <!-- a file drag over the window shows one labelled overlay over the whole gallery; frames dragged from tiles do not -->
    <c-drop-zone
      class="c-gallery__zone"
      :accepts="dropKinds"
      inset
      :label="t().addDoor.drop"
      :sub="dropSub"
      @files="onDropFiles"
    >
      <div
        ref="scroller"
        class="c-gallery__scroll"
        :class="{ 'c-gallery__scroll_bar': barShown }"
        tabindex="-1"
        @scroll.passive="onScroll"
        @click="onScrollerClick"
      >
        <c-empty-state
          v-if="data.failed.value"
          icon="gallery"
          :text="w().common.couldNotLoad"
          retry
          @retry="data.retry()"
        />
        <div
          v-else-if="data.loading.value && sections.length === 0"
          class="c-gallery__skeleton"
          :style="{ '--ghost-h': ghost.height, '--ghost-w': ghost.width }"
          aria-hidden="true"
        >
          <span v-for="n in GHOSTS" :key="n" class="c-gallery__ghost" />
        </div>
        <c-empty-state
          v-else-if="sections.length === 0"
          :icon="emptyIcon"
          :text="emptyText"
          :hint="emptyHint"
          :kbd="emptyKeys"
        >
          <c-gallery-empty-step v-if="emptyStep" :step="emptyStep" :hint="emptyStepHint" />
          <c-gallery-add-door
            v-if="data.addDoor.value"
            labelled
            :quiet="emptyStep !== null"
            :offline="offline"
            :busy="importing"
            :phone="phone"
            @pick="pickFiles"
          />
          <c-button v-if="cutInForce" class="c-gallery__show-all" compact quiet @click="showAll">
            {{ w().common.showAll }}
          </c-button>
        </c-empty-state>
        <div
          v-else
          ref="canvas"
          class="c-gallery__canvas"
          :class="{
            'c-gallery__canvas_gliding': flip.gliding.value,
          }"
          :style="{ '--flow-h': `${flow.height}px` }"
        >
          <template v-for="block in shown" :key="block.key">
            <template v-if="block.kind === 'head'">
              <div
                v-if="block.item.kind === 'day'"
                class="c-gallery__block"
                :style="{ '--block-top': `${block.top}px`, '--block-h': `${block.height}px` }"
              >
                <c-gallery-day-head :head="block.item" />
              </div>
              <div
                v-else
                class="c-gallery__block"
                data-head
                :style="{ '--block-top': `${block.top}px`, '--block-h': `${block.height}px` }"
                @click.stop="heads.select(block.item)"
                @contextmenu.prevent="
                  heads.ask(block.item, { x: $event.clientX, y: $event.clientY })
                "
              >
                <c-gallery-group-head :head="block.item" :width="width" :clock-only="dayHeaded" />
              </div>
            </template>
            <div
              v-else-if="block.kind === 'note'"
              class="c-gallery__block"
              :style="{ '--block-top': `${block.top}px`, '--block-h': `${block.height}px` }"
            >
              <c-gallery-note
                :note="block.item"
                :clamped="isClamped(block.item.message, width)"
                :ruled="ruledNotes.has(block.item.id)"
                :pulse="pulseNote === block.item.id"
                :vote="data.vote.value"
                :expanded="expandedNotes.has(block.item.id)"
                @toggle="toggleNote(block.item)"
                @open="(id) => run('open', [id])"
              />
            </div>
            <c-gallery-row
              v-else
              class="c-gallery__block"
              :style="{ '--block-top': `${block.top}px`, '--block-h': `${block.height}px` }"
              :block="block"
              :ratio="ratio"
              :tab-key="tabKey"
              :touch="touch"
              :crowd="crowd"
              :paused="data.paused.value"
              :trash="trashView"
              :carried="reorder.carried.value"
              :holding="reorder.holding.value"
              :can-purge="canPurge"
              :lost="lostProject !== null"
              @pick="onPick"
              @tap="(entry) => onTouch('tap', entry)"
              @hold="(entry) => onTouch('long-press', entry)"
              @open="(entry) => runOn('open', entry)"
              @like="(entry) => runOn('like', entry)"
              @dislike="(entry) => runOn('dislike', entry)"
              @favorite="(entry) => runOn('favorite', entry)"
              @comment="(entry) => runOn('comment', entry)"
              @params="(entry) => runOn('params', entry)"
              @restore="runOn('restore', $event)"
              @purge="runOn('purge', $event)"
              @menu="onMenu"
              @hover="onHover"
              @carry="onCarry"
              @cancel="(entry) => cancelPending(entry, false)"
              @skip="skipPending"
              @open-card="
                (entry) =>
                  entry.cardId !== undefined &&
                  store.emit({ kind: 'open-card', card: entry.cardId })
              "
              @pending-menu="onPendingMenu"
              @pending-hover="onPendingHover"
            />
          </template>
        </div>
      </div>
    </c-drop-zone>
    <c-gallery-add-door
      v-if="addDoorShown"
      class="c-gallery__door"
      :class="{ 'c-gallery__door_away': barAway }"
      :offline="offline"
      :busy="importing"
      :phone="phone"
      @pick="pickFiles"
    />
    <c-gallery-selection-bar
      v-if="selectionBarShown"
      class="c-gallery__bar"
      :class="{ 'c-gallery__bar_away': barAway }"
      :count="store.selected.length"
      :all-liked="allLiked"
      :all-disliked="allDisliked"
      :all-favorite="allFavorite"
      :in-collection="collect.id.value !== null"
      :can-rerun="canRerun"
      :can-ref="canRef"
      :held="held"
      :trash="trashView"
      :can-purge="canPurge"
      :touch="touch"
      :session="anonymous"
      @more="onBarMenu"
      @open="run('open', store.selected)"
      @move="(at) => relocation.openMove(store.selected, at)"
      @restore="run('restore', store.selected)"
      @purge="run('purge', store.selected)"
      @ref="run('ref', store.selected)"
      @variants="run('variants', store.selected)"
      @save="run('save', store.selected)"
      @sheet="run('sheet', store.selected)"
      @like="run('like', store.selected)"
      @dislike="run('dislike', store.selected)"
      @favorite="run('favorite', store.selected)"
      @collect="onBarCollect"
      @uncollect="run('uncollect', store.selected)"
      @trash="run('trash', store.selected)"
      @clear="store.clear()"
    />
    <c-confirm
      v-model:open="purgeOpen"
      :title="purgeTitle"
      :confirm-label="purgeLabel()"
      @confirm="deleteForGood"
    />
    <c-menu
      v-model:open="menuOpen"
      mode="action"
      :anchor="menuPoint"
      :by-touch="menuByTouch"
      :entries="menuEntries"
      @action="onMenuAction"
    />
    <c-menu
      v-model:open="heads.menuOpen.value"
      mode="action"
      :anchor="heads.menuPoint.value"
      :entries="heads.menuEntries.value"
      @action="heads.onAction"
    />
    <c-place-dialog :dialog="relocation.dialog" />
    <c-sheet-viewer />
    <c-move-pick :pick="relocation.movePick" />
    <c-upscale-menu :ask="upscaleAsk" :sizes="upscaleSizes" @pick="onUpscalePick" />
    <c-other-model-menu
      :ask="otherModelAsk"
      :choices="otherModelChoices"
      @pick="onOtherModelPick"
    />
    <c-collect-menu
      v-if="collect.asked.value !== null"
      v-model:open="collect.open.value"
      :point="collect.asked.value.point"
      :ids="collect.asked.value.ids"
      :by-touch="collect.asked.value.byTouch"
    />
    <c-menu
      v-model:open="pendingMenuOpen"
      mode="action"
      :anchor="pendingMenuPoint"
      :by-touch="pendingMenuByTouch"
      :entries="pendingMenuEntries"
      @action="onPendingMenuAction"
    />
  </div>
</template>

<style lang="sass" scoped>
// the floating control (the selection bar or the add door) covers this much of the bottom edge: its offset and its height
// (the bar is `float-bar-h` tall, the door, the PC's square on both devices, is shorter): one room for both
$bar-room: foot-inset() + size(float-bar-h)

.c-gallery
  position: relative
  display: grid
  grid-template-rows: auto minmax(0, 1fr)
  min-width: 0
  min-height: 0
  +surface(gallery)

.c-gallery__toolbar
  grid-row: 1

// the drop zone is the gallery's second row; the scroll area fills it, and the overlay (inset) covers it
.c-gallery__zone
  grid-row: 2
  display: grid
  grid-template: minmax(0, 1fr) / minmax(0, 1fr)
  min-height: 0

// the content's right edge stays 16 px with or without a bar: `scroll-gutter` holds the bar's 6 px with a
// mouse and is plain padding on touch, so the tiles end where the toolbar's content does
.c-gallery__scroll
  min-height: 0
  padding: space(4)
  overflow-y: auto
  // the browser scrolls; the pinch is the gallery's (it steps the rows, `usePinchRows`), not the page's zoom
  touch-action: pan-y
  +scroll-gutter(space(4))
  +custom-scroll
  // a click on its empty place focuses it (arrows then scroll it), but it is no control: no ring after a key
  &:focus-visible
    outline: none
  +phone
    padding-block: space(3)

// a bar floats over the end of the list: its room is added under the content's own padding, so the last row's bars stand clear of it
// (padding, not a margin on the last child, which a scroll area does not count); it follows the bar, which is not always shown
.c-gallery__scroll.c-gallery__scroll_bar
  // variables because the lint rule takes only variables as a value, not a calc
  --c-gallery-scroll-end: calc(#{space(4)} + #{$bar-room})
  padding-bottom: var(--c-gallery-scroll-end)
  +phone
    --c-gallery-scroll-end: calc(#{space(3)} + #{$bar-room})

// the empty view's one step: on the phone a 48 px target (the compact button keeps its 32 px on the PC)
.c-gallery__show-all.c-button_compact
  +phone(height, size(touch-target))

// the height of everything loaded, so the scrollbar is true; rows hang from it by their top
.c-gallery__canvas
  position: relative
  height: var(--flow-h)

// the tiles of a reorder glide to their new boxes (`useFlip` sets their old box as a `translate` and a `scale` from the top-left corner
// and lets it go); only while it runs, so a resize or a scroll never glides
.c-gallery__canvas_gliding :deep(.c-gallery-row__tile)
  +glide((translate, scale))

// while the first page loads: grey tiles that breathe, at the row height the slider set
.c-gallery__skeleton
  display: grid
  grid-template-columns: repeat(auto-fill, minmax(var(--ghost-w), 1fr))
  gap: space(3)
  overflow: hidden
  height: 100%

.c-gallery__ghost
  height: var(--ghost-h)
  +squircle(sm)
  background: surface(panel)
  --tile-pulse-to: #{surface(raised)}
  +animate(c-tile-pulse, pulse, infinite)

.c-gallery__block
  position: absolute
  top: var(--block-top)
  right: 0
  left: 0
  height: var(--block-h)

// a request's head selects its frames on a press
.c-gallery__block[data-head]
  cursor: pointer

.c-gallery__bar
  position: absolute
  bottom: foot-inset()
  left: 50%
  z-index: z(raised)
  // centred by `translate`, not `transform`: the bar's own entry animation (`c-menu-in`) sets `transform` and would otherwise glide it
  // sideways from the corner it hangs from to its place, a press landing on the buttons passing under the finger
  translate: -50% 0

// «Додати зображення» is a square in the bottom right corner, level with «Згенерувати»: the foot's insets (16 and 16, on the phone too)
.c-gallery__door
  position: absolute
  right: foot-inset()
  bottom: foot-inset()
  z-index: z(raised)

// a file is on its way over the window: the drop overlay is the one target, the floating control leaves it the place and the events
.c-gallery__bar_away,
.c-gallery__door_away
  opacity: 0
  pointer-events: none
</style>
