<script setup lang="ts">
import {
  CardIdSchema,
  CollectionIdSchema,
  FrameIdSchema,
  WorkspaceIdSchema,
} from '@onart/contracts';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { useCollections } from '../../entities/collection/index.ts';
import { useFrameStore } from '../../entities/frame/index.ts';
import {
  CProjectPick,
  projectsOf,
  provideProjectScope,
  useDefaultThread,
  useGenerationTarget,
  useProjects,
  useRecheckOnOpen,
  useWorkspaceProjects,
} from '../../entities/project/index.ts';
import {
  CAnonymousEnd,
  CSessionHead,
  isAnonymous,
  useWorkspaceStore,
  useCaptureGuard,
  useSessionEnd,
  useWorkspaces,
  workspaceOnScreen,
} from '../../entities/workspace/index.ts';
import {
  COMPACT_QUERY,
  matchesNow,
  PHONE_QUERY,
  showSide,
  TABLET_QUERY,
  useMediaQuery,
  arrowOf,
  focusZone,
  isEscape,
  trackPress,
  underModal,
} from '../../shared/lib/index.ts';
import {
  RIGHT_DEFAULT,
  RIGHT_MAX,
  RIGHT_MIN,
  useShellStore,
} from '../../features/shell-layout/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { CSegmented } from '../../shared/ui/index.ts';
import { CCertInstall } from '../../widgets/c-cert-install/index.ts';
import { CGallery, hidesVote, useGalleryView } from '../../widgets/c-gallery/index.ts';
import { CParamsPanel } from '../../widgets/c-params-panel/index.ts';
import { CPreview } from '../../widgets/c-preview/index.ts';
import { CProjectsPanel } from '../../widgets/c-projects-panel/index.ts';
import { CTopBar } from '../../widgets/c-top-bar/index.ts';
import { isPanelsToggle, isProjectFind, noteShellKey, zoneKey } from './shell-keys.ts';
import { useFoldedHeadWidth } from './use-folded-head.ts';
import { useSelectionBack } from './use-selection-back.ts';
import { useSidePlace } from './use-side-place.ts';

import type { ProjectScope } from '../../entities/project/index.ts';
import type { ShellLayout } from '../../features/shell-layout/index.ts';
import type { CardId, CollectionId, FrameId, ProjectId, Vote, WorkspaceId } from '@onart/contracts';

/**
 * The studio page: the full-bleed frame of the mockup — the top bar, the left panel
 * «Колекції», the gallery in the middle and the resizable parameters panel on the right — plus the
 * preview modal's place. The selected project lives in the route (`/app/#/p/<projectId>`, «Обране»
 * is `/favorites`, a collection is `/c/<collectionId>`, «Кошик» is `/trash`); `/` lands on the first project. The UI knows projects only: what it generates goes
 * to the project's default thread «main» (`threads.ensure`), published with the project to everything
 * below as the project scope (`useProjectScope`). The three empty regions marked `data-slot` are where
 * the gallery, the parameters and the preview plug in. Ctrl+\ hides or shows the projects panel, the only one
 * that collapses; folded (desktop and tablet), only its body hides: its head row (the workspace and the toggle, as wide as its content)
 * stays over the start of the gallery's top line, which leaves it exactly that room, and no column is left
 * (the phone's drawer leaves none). Folded, the top line also says the collection's bare count and lists the workspace's collections from its chooser.
 * The right panel is always a column beside the gallery, on a tablet too (capped at its least width there). What hangs
 * over the gallery (the phone's drawer, the tablet's open panel) closes on a pick, on a press outside it (a scrim: dark
 * on the phone, clear on the tablet) and on Esc inside it.
 */
const route = useRoute();
const router = useRouter();
const shell = useShellStore();
const projectsPanel = ref<InstanceType<typeof CProjectsPanel> | null>(null);
const galleryView = useGalleryView();
const frameStore = useFrameStore();
useSelectionBack(router, route, frameStore);
const phone = useMediaQuery(PHONE_QUERY);
const tablet = useMediaQuery(TABLET_QUERY);
shell.start(matchesNow(COMPACT_QUERY));
// a panel the screen collapsed (nobody chose it) comes back when the page widens
const compact = useMediaQuery(COMPACT_QUERY);
watch(compact, shell.follow);

const layout = computed<ShellLayout>(() =>
  phone.value ? 'phone' : tablet.value ? 'tablet' : 'desktop',
);

const projects = useProjects();
const favorites = computed(() => route.name === 'favorites');
const trash = computed(() => route.name === 'trash');
// a collection's view: `/c/<collectionId>`, the frames of one collection of every project
const collectionId = computed<CollectionId | null>(() => {
  const parsed = CollectionIdSchema.safeParse(route.params.collectionId);
  return route.name === 'collection' && parsed.success ? parsed.data : null;
});
/** Whether the gallery on screen takes a frame off the list once it carries `vote` (null: cleared): the open frame's vote then says so. */
const hidesFrameVote = (vote: Vote | null): boolean =>
  hidesVote(
    galleryView.filter,
    favorites.value || trash.value || collectionId.value !== null,
    vote,
  );
const collections = useCollections();
const collection = computed(
  () => collections.data.value?.find((one) => one.id === collectionId.value) ?? null,
);
const routeProjectId = computed(() =>
  route.name === 'project' && typeof route.params.projectId === 'string'
    ? route.params.projectId
    : null,
);
const selected = computed(
  () => projects.data.value?.find((project) => project.id === routeProjectId.value) ?? null,
);
const projectId = computed(() => selected.value?.id ?? null);
const thread = useDefaultThread(projectId);
// a project is looked at again when it is opened: its folder may have gone since the studio last checked
const recheckOnOpen = useRecheckOnOpen();
watch(
  projectId,
  (id) => {
    if (id !== null) {
      void recheckOnOpen(id);
    }
  },
  { immediate: true },
);

// the workspace on screen follows the project in the route, else this device's last
const workspaces = useWorkspaces();
const workspaceStore = useWorkspaceStore();
// «Обране» and «Кошик» have no project: they carry the workspace in `?ws=`, so the session stays on screen there
// a collection belongs to a workspace, which is the one on screen while its view is open
const routeWorkspaceId = computed<WorkspaceId | null>(() => {
  const parsed = WorkspaceIdSchema.safeParse(route.query.ws);
  return parsed.success ? parsed.data : (collection.value?.workspaceId ?? null);
});
const workspace = computed(() =>
  workspaceOnScreen(
    workspaces.data.value,
    workspaceStore.lastId,
    routeProjectId.value !== null && projects.data.value === undefined ? 'wait' : selected.value,
    routeWorkspaceId.value,
  ),
);
const workspaceId = computed<WorkspaceId | null>(() => workspace.value?.id ?? null);
// the anonymous session is on screen only through its project; it is never this device's last workspace, so when it
// ends the window lands on the last normal one
const anonymous = computed(() => isAnonymous(workspace.value));
// the session's history, finished jobs and notifications go with it
useSessionEnd();
watch(
  workspace,
  (shown) => {
    if (shown !== null) {
      // the parameters panel follows the workspace shown, the session included
      workspaceStore.show(shown.id, isAnonymous(shown));
      if (!isAnonymous(shown)) {
        workspaceStore.remember(shown.id);
      }
    }
  },
  { immediate: true, flush: 'sync' },
);
// the window tells the studio which side it shows with every call, and the stream follows it
watch(
  anonymous,
  (on) => {
    showSide(on ? 'session' : 'normal');
  },
  { immediate: true, flush: 'sync' },
);
// the Electron window hides from screen capture while the session's workspace is what it shows (and not for any other)
useCaptureGuard(anonymous);
// each side keeps its own place: leaving it and coming back lands there, not on the workspace's first project
const sidePlace = useSidePlace(router, route, {
  anonymous: () => anonymous.value,
  projects: () => projects.data.value,
  collections: () => collections.data.value,
  lastId: () => workspaceStore.lastId,
});
const projectsHere = useWorkspaceProjects(workspaceId);

const scope: ProjectScope = {
  project: selected,
  projectId,
  threadId: computed(() => thread.data.value?.id ?? null),
  favorites,
  trash,
  collection: collectionId,
  workspaceId,
  anonymous,
};
// where «Згенерувати» sends a frame: this project, or the last one on screen in a view with none («Обране»)
provideProjectScope({ ...scope, target: useGenerationTarget(scope) });

// `/` (and a link to a project that is gone) lands on the first project of the workspace once the list is there; the address is watched
// too: another replace (the settings window naming an old section id) can cancel this one while nothing else here changes, and `/` must be left again
watch(
  [
    projectsHere,
    () => projects.isFetching.value,
    favorites,
    trash,
    collectionId,
    selected,
    () => route.fullPath,
  ],
  () => {
    const first = projectsHere.value[0];
    const aside = favorites.value || trash.value || collectionId.value !== null;
    if (first !== undefined && !projects.isFetching.value && !aside && !selected.value) {
      // a preview of a frame of the vanished project (`frame`, `vs`, `info`) must not stay open on the next one
      const query = Object.fromEntries(
        Object.entries(route.query).filter(([key]) => !['frame', 'vs', 'info'].includes(key)),
      );
      void router.replace({ name: 'project', params: { projectId: first.id }, query });
    }
  },
  { immediate: true },
);

// a collection deleted under its open view (or a link to one that is gone) leaves for the first project of the workspace
watch(
  [collectionId, () => collections.data.value],
  () => {
    if (
      collectionId.value !== null &&
      collections.data.value !== undefined &&
      collection.value === null
    ) {
      void router.replace({ name: 'studio' });
    }
  },
  { immediate: true },
);

// the open frame lives in the route (`?frame=<id>`): a link opens it, Back and Esc close it. The settings modal
// (`?settings=`) opens over it and the viewer stays under the modal (closing the settings returns to it)
const previewId = computed<FrameId | null>(() => {
  const parsed = FrameIdSchema.safeParse(route.query.frame);
  return parsed.success ? parsed.data : null;
});

// a card whose request has not finished its first frame opens by its card (`?card=<id>`) and is replaced by `?frame=` when its main lands
const makingId = computed<CardId | null>(() => {
  const parsed = CardIdSchema.safeParse(route.query.card);
  return previewId.value === null && parsed.success ? parsed.data : null;
});

// the second frame of a comparison lives in the route too (`&vs=<id>`); it is only ever read with `frame`
const againstId = computed<FrameId | null>(() => {
  const parsed = FrameIdSchema.safeParse(route.query.vs);
  return previewId.value !== null && parsed.success ? parsed.data : null;
});

// the preview closed (Esc, «Назад», the browser's Back): the gallery stands on the frame it ended on, so the next key acts on that
// one and not on the tile it was opened from. A comparison ends with nothing selected.
watch([previewId, againstId], ([now], [before, comparedBefore]) => {
  if (now === null && before !== null && comparedBefore === null) {
    frameStore.emit({ kind: 'show', id: before });
  }
});

/**
 * Opens the preview on `id` (a step to a neighbour replaces the entry), or closes it with null (the phone's info sheet with it).
 * `against` opens the comparison of `id` and it (a swap replaces the entry); without it the comparison ends.
 */
function showPreview(id: FrameId | null, against?: FrameId): void {
  const dropped = id === null ? ['frame', 'vs', 'info', 'card'] : ['frame', 'vs', 'card'];
  const query = Object.fromEntries(
    Object.entries(route.query).filter(([key]) => !dropped.includes(key)),
  );
  const open = against === undefined ? { frame: id } : { frame: id, vs: against };
  const location = { query: id === null ? query : { ...query, ...open } };
  // the frame that lands in a card's place replaces its `?card=` entry, so Back does not return to the card in the making
  const fresh = previewId.value === null && makingId.value === null;
  void (fresh && id !== null ? router.push(location) : router.replace(location));
}

/** Opens the viewer on a card in the making (its tile's press), with a new history entry. */
function showCard(card: CardId): void {
  void router.push({ query: { ...route.query, card } });
}

// the phone's info sheet lives in the route too (`&info=1`), pushed, so Back closes the sheet before the preview
const infoOpen = computed(() => previewId.value !== null && route.query.info === '1');
let infoPushed = false;
watch(infoOpen, (open) => {
  if (!open) {
    infoPushed = false;
  }
});

/** Opens the info sheet with a new history entry; closes it by going back to it, or replaces the entry when a link opened the sheet. */
function setInfo(open: boolean): void {
  if (open === infoOpen.value || (open && previewId.value === null)) {
    return;
  }
  if (open) {
    infoPushed = true;
    void router.push({ query: { ...route.query, info: '1' } });
  } else if (infoPushed) {
    router.back();
  } else {
    const rest = Object.fromEntries(Object.entries(route.query).filter(([key]) => key !== 'info'));
    void router.replace({ query: rest });
  }
}

const leftOpen = computed(() => (phone.value ? shell.drawer : shell.left));
/** The panel closed (a desktop's or tablet's hidden panel, the phone's closed drawer): only its head row stays, over the gallery head. */
const collapsed = computed(() => !anonymous.value && !leftOpen.value);
// the right panel never collapses: it is hidden only by the phone's tab
const rightOpen = computed(() => !phone.value || shell.tab === 'params');
/** The panel's count row is out of sight (folded, the phone's drawer, the session): the top line says the bare count itself. */
const countInLine = computed(() => collapsed.value || layout.value === 'phone' || anonymous.value);
/** The folded head's own width: the top line starts after it. */
const headWidth = useFoldedHeadWidth(
  computed(() => {
    const el: unknown = projectsPanel.value?.$el;
    return el instanceof HTMLElement ? el : null;
  }),
  collapsed,
  computed(() => workspace.value?.name),
);
/** The collections chooser of the folded top line: the workspace's projects, as the finder lists them, from the button pressed. */
const chooserOpen = ref(false);
const chooserAnchor = ref<HTMLElement | null>(null);

function openChooser(anchor: HTMLElement): void {
  chooserAnchor.value = anchor;
  chooserOpen.value = true;
}
const tabs = computed(
  () =>
    [
      { value: 'gallery', label: w().web.entities.workspace.look.icons.images },
      { value: 'params', label: w().web.pages.pStudio.params },
    ] as const,
);

/** A pick (a project, «Обране», «Кошик») closes what hangs over the gallery: the phone's drawer, the tablet's open panel. */
function dismissLeft(): void {
  shell.drawer = false;
  if (layout.value === 'tablet') {
    shell.left = false;
  }
}

function open(id: ProjectId): void {
  dismissLeft();
  // coming into the session again lands where the user left it, not on its first project
  const there = projects.data.value?.find((one) => one.id === id)?.workspaceId;
  const sessionHere = workspaces.data.value?.find((one) => one.id === there);
  const back =
    !anonymous.value && there !== undefined && isAnonymous(sessionHere)
      ? sidePlace.placeIn('session', there)
      : null;
  void router.push(back ?? { name: 'project', params: { projectId: id } });
}

/** A workspace was picked in the panel's head: it becomes this device's last, and a project of the old one gives way to the new one's first. */
function openWorkspace(id: WorkspaceId): void {
  // leaving the session lands on the place the normal side was left at, when that was in this workspace
  const back = anonymous.value ? sidePlace.placeIn('normal', id) : null;
  workspaceStore.remember(id);
  if (back !== null) {
    void router.push(back);
  } else if (favorites.value || trash.value) {
    // leaves the session's side view (its `ws`) for the picked workspace's; a view with no `ws` already follows `remember`
    if (routeWorkspaceId.value !== null) {
      void router.push({ name: favorites.value ? 'favorites' : 'trash' });
    }
  } else if (routeProjectId.value !== null || collectionId.value !== null) {
    // a collection is its workspace's: another workspace opens on its first project, as a project's does
    const [first] = projectsOf(projects.data.value, id);
    void router.push(
      first === undefined
        ? { name: 'studio' }
        : { name: 'project', params: { projectId: first.id } },
    );
  }
}

/** The query a side view carries: the session on screen (only it is not this device's choice), so its own favourites and trash stay reachable. */
function workspaceQuery(): { ws?: WorkspaceId } {
  return anonymous.value && workspaceId.value !== null ? { ws: workspaceId.value } : {};
}

/**
 * «Відкрити в колекції»: the frame's project opens as a pick in the panel does (a new history entry, so Back returns to «Обране» or
 * the collection, with the viewer open if it was), and the gallery is left the request to bring the frame's card into view (`revealFrame`).
 */
function openCardIn(card: CardId, project: ProjectId): void {
  galleryView.revealFrame = { card, projectId: project };
  open(project);
}
let stopIntents: () => void = () => undefined;

function openFavorites(): void {
  dismissLeft();
  void router.push({ name: 'favorites', query: workspaceQuery() });
}

function openCollection(id: CollectionId): void {
  dismissLeft();
  void router.push({ name: 'collection', params: { collectionId: id } });
}

function openTrash(): void {
  dismissLeft();
  void router.push({ name: 'trash', query: workspaceQuery() });
}

const frame = ref<HTMLElement | null>(null);
/** The zones F6 walks, in the order of the screen: the bar, the projects, the gallery, the parameters. */
const ZONES = [
  '.p-studio__top',
  '.p-studio__left',
  '[data-slot="gallery"]',
  '[data-slot="params"]',
];

/** F6 and Shift+F6: focus goes to the next (previous) zone; the preview, a layer of its own, keeps its keys. */
function walkZones(event: KeyboardEvent, direction: 'next' | 'prev'): void {
  if (previewId.value !== null || makingId.value !== null) {
    return;
  }
  noteShellKey(event, 'zones');
  event.preventDefault();
  focusZone(
    ZONES.map((zone) => frame.value?.querySelector(zone) ?? null),
    direction === 'prev',
  );
}

function onKeydown(event: KeyboardEvent): void {
  const zone = zoneKey(event);
  if (zone !== null) {
    walkZones(event, zone);
  } else if (isPanelsToggle(event)) {
    // the session draws no panel: the key has nothing to show or hide
    if (anonymous.value) {
      return;
    }
    noteShellKey(event, 'panels');
    event.preventDefault();
    shell.toggleLeft(layout.value);
  } else if (isProjectFind(event)) {
    // the session has no projects to find; the browser's print stays shut
    noteShellKey(event, 'find');
    event.preventDefault();
    projectsPanel.value?.openFind();
  } else if (
    isEscape(event) &&
    !event.defaultPrevented &&
    layout.value !== 'desktop' &&
    leftOpen.value &&
    event.target instanceof Element &&
    event.target.closest('.p-studio__left') !== null
  ) {
    // Esc inside the hanging panel (a menu or a confirm of its own has taken the key already) closes it, as a pick does
    dismissLeft();
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
  stopIntents = frameStore.onIntent((intent) => {
    if (intent.kind === 'open-in-project') {
      openCardIn(intent.card, intent.projectId);
    } else if (intent.kind === 'open-card') {
      showCard(intent.card);
    }
  });
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  stopIntents();
});

// the right panel's edge: drag, arrow keys (← widens), double-click resets
const KEY_STEP = 16;

/** A press on the edge: past the one slop the width follows the pointer; Esc or a right click puts it back, and the release's click is eaten. */
function startResize(event: PointerEvent): void {
  if (event.button !== 0) {
    return;
  }
  const from = { x: event.clientX, width: shell.rightWidth };
  trackPress(event, {
    captureEl: event.currentTarget as HTMLElement,
    axis: 'x',
    onMove: (next) => {
      shell.setRightWidth(from.width + from.x - next.clientX);
    },
    onEnd: ({ how }) => {
      if (how === 'esc' || how === 'right') {
        shell.setRightWidth(from.width);
      }
    },
  });
}

function resizeByKey(event: KeyboardEvent): void {
  const arrow = arrowOf(event);
  const direction = arrow === 'left' ? 1 : arrow === 'right' ? -1 : 0;
  if (direction !== 0) {
    event.preventDefault();
    shell.setRightWidth(shell.rightWidth + direction * KEY_STEP);
  }
}
</script>

<template>
  <div
    ref="frame"
    class="p-studio"
    :class="{
      'p-studio_tablet': layout === 'tablet',
      'p-studio_phone': layout === 'phone',
      'p-studio_overlay': layout === 'tablet' && leftOpen,
      'p-studio_left-collapsed': collapsed,
      'p-studio_session': anonymous,
      'p-studio_right-hidden': !rightOpen,
      'p-studio_gallery-hidden': layout === 'phone' && rightOpen,
    }"
    :style="{
      '--p-studio-right-px': `${shell.rightWidth}px`,
      '--p-studio-head-w': headWidth === null ? undefined : `${headWidth}px`,
    }"
  >
    <c-top-bar
      class="p-studio__top"
      :left-open="leftOpen"
      @toggle-left="shell.toggleLeft(layout)"
    />
    <!-- everything under the bar goes inert as one while a modal is open (a new child belongs here); the wrapper adds no box -->
    <div class="p-studio__under" :inert="underModal || undefined">
      <c-cert-install class="p-studio__notice" />
      <div class="p-studio__main">
        <c-projects-panel
          v-if="!anonymous"
          ref="projectsPanel"
          class="p-studio__left"
          :class="{
            'p-studio__left_overlay': layout === 'tablet' && leftOpen,
            'p-studio__left_drawer': layout === 'phone' && leftOpen,
            'p-studio__left_off': layout === 'phone' && rightOpen && collapsed,
          }"
          :collapsed="collapsed"
          :inert="(collapsed && previewId !== null) || undefined"
          :workspace-id="workspaceId"
          :selected-id="projectId"
          :favorites-selected="favorites"
          :trash-selected="trash"
          :collection-selected-id="collectionId"
          @toggle="shell.toggleLeft(layout)"
          @select="open"
          @select-workspace="openWorkspace"
          @select-favorites="openFavorites"
          @select-collection="openCollection"
          @select-trash="openTrash"
        />
        <div
          v-if="layout !== 'desktop' && leftOpen && !anonymous"
          class="p-studio__scrim"
          data-testid="panel-scrim"
          @click="dismissLeft"
        />
        <section
          class="p-studio__gallery"
          :aria-label="w().web.pages.pStudio.galleryPanel"
          data-slot="gallery"
        >
          <c-gallery
            class="p-studio__gallery-view"
            :show-count="countInLine"
            :chooser="collapsed"
            @choose="openChooser"
            @relocate="(project) => projectsPanel?.openRelocate(project)"
          >
            <template v-if="anonymous" #lead>
              <c-session-head class="p-studio__session-head" @select="openWorkspace" />
            </template>
          </c-gallery>
        </section>
        <c-project-pick
          v-model:open="chooserOpen"
          :workspace-id="workspaceId"
          :current="projectId"
          :anchor="chooserAnchor"
          @pick="open"
        />
        <aside
          class="p-studio__right"
          :aria-label="w().web.pages.pStudio.params"
          data-slot="params"
        >
          <div
            class="p-studio__resizer"
            role="separator"
            aria-orientation="vertical"
            :aria-label="w().web.pages.pStudio.paramsResizer"
            :aria-valuemin="RIGHT_MIN"
            :aria-valuemax="RIGHT_MAX"
            :aria-valuenow="shell.rightWidth"
            tabindex="0"
            @pointerdown="startResize"
            @keydown="resizeByKey"
            @dblclick="shell.setRightWidth(RIGHT_DEFAULT)"
          />
          <c-params-panel class="p-studio__params" />
        </aside>
      </div>
      <div class="p-studio__preview" data-slot="preview">
        <c-preview
          :frame-id="previewId"
          :card-id="makingId"
          :against-id="againstId"
          :info="infoOpen"
          :hides-vote="hidesFrameVote"
          @open="showPreview"
          @close="showPreview(null)"
          @info="setInfo"
        />
      </div>
      <c-anonymous-end />
      <c-segmented
        v-if="layout === 'phone'"
        v-model="shell.tab"
        class="p-studio__tabs"
        fill
        :options="tabs"
        :label="w().web.pages.pStudio.tabs"
      />
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the frame: the top bar and the three columns, and on a phone the tabs. Hidden (desktop and tablet), the projects panel
// is its toggle alone, standing over the gallery head's left end: no column, no strip; the phone's drawer is
// gone while closed. The right panel always has its column.
.p-studio
  --p-studio-left-w: #{size(panel-left)}
  display: grid
  grid-template-rows: size(topbar) auto minmax(0, 1fr) auto
  height: vh(page)
  +surface(gallery)

.p-studio_left-collapsed
  --p-studio-left-w: 0px

// the anonymous session has no projects panel at all: no column, no toggle, so the gallery's head keeps no room for one
.p-studio_session
  --p-studio-left-w: 0px

// the gallery's head leaves the toggle its room (the gallery reads this, 0 where it is unset); the title keeps its x.
// A tablet sets it open too: the open panel hangs over the head, and the head must not reflow between the states.
// Once the folded head is measured (`--p-studio-head-w`, set by the script) the room is exactly its width less the line's own 16 px edge;
// before that (or without layout) it is the rail's.
// The phone's closed drawer is the same fold (its head row stands over the gallery's top line); open, the drawer hangs over the line and the line keeps its place.
.p-studio_left-collapsed,
.p-studio_tablet,
.p-studio_phone
  --p-studio-head-inset: calc(var(--p-studio-head-w) - #{space(4)})
  --gallery-head-inset: var(--p-studio-head-inset, #{size(panel-rail)})

.p-studio_session
  --gallery-head-inset: 0px

// the folded panel's head row is placed over the start of the gallery's top line (the page places its child): on the line's own
// height, above the gallery's head, below what hangs over the gallery (`overlay`: the tablet's open panel, never both); its width is its content's
.p-studio_left-collapsed .p-studio__left
  position: absolute
  top: 0
  left: 0
  z-index: z(raised)

// carries `inert` alone: its children stay grid items of the frame
.p-studio__under
  display: contents

.p-studio__top
  grid-row: 1

// the install notice of another device: a row of its own under the bar, no height while it is not drawn
.p-studio__notice
  grid-row: 2
  padding: space(1) space(4)

.p-studio__main
  position: relative
  display: grid
  grid-row: 3
  grid-template-columns: var(--p-studio-left-w) minmax(0, 1fr) var(--p-studio-right-px)
  min-height: 0

.p-studio__left
  grid-column: 1
  grid-row: 1
  min-width: 0

.p-studio__gallery
  grid-column: 2
  grid-row: 1
  min-width: 0
  min-height: 0
  overflow: hidden

.p-studio__gallery-view
  height: 100%

// the session's tile stands where the workspace head's tile stands (the head's 36 px box is 4 px wider than the tile), so it does not jump on entering the session.
// The head is as wide as its contents (the session has no panel whose edge its separator would stand at); the gallery starts at x = 0 in the session,
// and the head starts at the line's padding less its margin
.p-studio__session-head
  margin-left: -(space(1))
  // the phone's line already has the tiles' 16 px edge
  +phone
    margin-left: 0

.p-studio__right
  position: relative
  grid-column: 3
  grid-row: 1
  min-width: 0
  min-height: 0
  +surface(panel)
  +hairline(left)
  container: panel / inline-size

.p-studio_right-hidden .p-studio__right
  display: none

// the parameters panel fills the right column
.p-studio__params
  height: 100%

// the draggable edge sits on the panel's hairline, wider than it to be easy to grab
.p-studio__resizer
  position: absolute
  top: 0
  bottom: 0
  left: 0
  z-index: z(raised)
  width: size(resizer)
  cursor: col-resize
  touch-action: none
  +hover-layer
  &:focus-visible
    background: var(--row-hover)

// the preview modal's place: it draws over the whole frame itself
.p-studio__preview
  display: contents

// tablet: the open projects panel hangs over the gallery (above its floating bars:
// `overlay` is one layer over their `raised`), which does not reflow; the bars themselves are invisible while it is open
// (they are centred on the gallery's whole width, so the panel would cut one mid-word).
// The right panel is a column as on a desktop, capped at its least width so the gallery keeps room (the resizer is gone)
.p-studio_tablet .p-studio__main
  grid-template-columns: 0 minmax(0, 1fr) min(var(--p-studio-right-px), #{size(panel-right-min)})

.p-studio_tablet .p-studio__resizer
  display: none

.p-studio_overlay :deep(.c-gallery__bar)
  visibility: hidden

.p-studio__left_overlay
  position: absolute
  top: 0
  bottom: 0
  left: 0
  z-index: z(overlay)
  width: size(panel-left)
  box-shadow: shadow(2)

// tablet: a clear scrim over the gallery and the right column, beside the hanging panel, catches the press that dismisses it
.p-studio_tablet .p-studio__scrim
  position: absolute
  top: 0
  right: 0
  bottom: 0
  left: size(panel-left)
  z-index: z(overlay)

// phone: the projects are a drawer over the gallery, the parameters a tab
.p-studio_phone .p-studio__main
  grid-template-columns: minmax(0, 1fr)

.p-studio_phone .p-studio__gallery,
.p-studio_phone .p-studio__right
  grid-column: 1

.p-studio_phone .p-studio__left_drawer
  position: fixed
  top: size(topbar)
  bottom: 0
  left: 0
  z-index: z(menu)
  width: size(drawer)
  max-width: 100%
  box-shadow: shadow(2)

// the parameters tab shows no gallery line, so the folded head row has nothing to stand over
.p-studio__left_off
  display: none

.p-studio_phone .p-studio__scrim
  +sheet-scrim

// on a phone one of the two shows, by tab
.p-studio_gallery-hidden .p-studio__gallery
  display: none

.p-studio_phone .p-studio__resizer
  display: none

// the tabs: a well of 52 px (`c-segmented`'s `fill` row: 48 px items and the well's 2 px padding), 12 px above and below (the same as the
// parameters bar's padding around «Згенерувати»). The margins sit inside the page: `fill` sets width 100%, which with the margins pokes past the edge, so the width is auto
.p-studio .p-studio__tabs
  grid-row: 4
  width: auto
  margin: space(3) space(4) safe-bottom(space(3))

// the toast clears what stands at the bottom of the phone (the root is the toast host's ancestor, not the page's), one gap
// (`$toast-gap`, 8 px: the one gap between a toast and any bar, door, tab well or button it stands above) over it. Gallery tab:
// the tab well and the bottom inset. «Параметри» tab: the tabs with their 12 px margin above, then the bar's bottom padding
// (12 px) and «Згенерувати» (40 px), so the toast covers neither the button nor the tabs. The bar's top padding is above the
// button, so it is not counted. The preview sets its own offset and wins.
$toast-gap: space(2)
$tabs-well-h: size(touch-target) + 2 * space(.5)
$tabs-h: calc(#{space(3)} + #{$tabs-well-h} + #{safe-bottom(space(3))})
$bar-below-button-h: calc(#{space(3)} + #{size(generate)})

:global(:root:has(.p-studio_phone):not(:has(.c-preview-phone)))
  --toast-offset: calc(#{safe-bottom(space(3))} + #{$tabs-well-h} + #{$toast-gap})

:global(:root:has(.p-studio_gallery-hidden):not(:has(.c-preview-phone)))
  --toast-offset: calc(#{$tabs-h} + #{$bar-below-button-h} + #{$toast-gap})

// …and what floats over the gallery's corner or centre: the selection bar (PC and phone) and the phone's add door (the page composes
// the gallery, so it reads the gallery's classes). The PC's square door in the corner lifts nothing: toasts stand on the gallery's
// centre at the bars' bottom inset. `--toast-lift` is added to the host's own bottom and brings the toast one gap above the control's
// top. On the PC the host stands at the bars' inset, so the lift is the control's height and the gap. On a phone the gallery ends above
// the tabs' 12 px margin, so from the host's base (a gap over the tab well) the control's top is the margin less the gap, the inset and
// the height up; the gap on top of it is the lift's own. Each rule holds at most two classes: the lift is set first and the screens
// that hide or cover the gallery take it back (equal specificity, so the order decides): the «Параметри» tab (the gallery is `display: none`)
// and the preview (it has its own offset and stands on the window's centre, not the gallery's: `--toast-x` outranks the gallery's
// `toastAnchor`)
$phone-toast-lift: space(3) - $toast-gap + foot-inset() + size(float-bar-h) + $toast-gap
// the add door is the PC's square, `generate` tall, in the same corner
$phone-door-lift: space(3) - $toast-gap + foot-inset() + size(generate) + $toast-gap

:global(:root:has(.c-gallery__bar))
  --toast-lift: #{size(float-bar-h) + $toast-gap}
  +phone
    --toast-lift: #{$phone-toast-lift}

:global(:root:has(.c-gallery__door))
  +phone
    --toast-lift: #{$phone-door-lift}

:global(:root:has(.p-studio_gallery-hidden))
  --toast-lift: 0px

:global(:root:has(.c-preview))
  --toast-lift: 0px
  --toast-x: 50%
</style>
