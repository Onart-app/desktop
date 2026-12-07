import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { promptLines } from '../../entities/frame/index.ts';
import { blockRange, layoutFlow, nextRowHeight, scrollToReveal, tileAt } from './layout.ts';
import { dayRuns, sectionDays } from './day-heads.ts';
import { noteHeight } from './note-layout.ts';
import { usePinchRows } from './pinch-rows.ts';
import { ROW_KEY_STEP, ROW_MAX, ROW_MIN, ROW_STEP, useGalleryView } from './view-store.ts';

import type { ImportSummary, NoteSummary, TurnSummary } from '@onart/contracts';
import type { Ref, WatchSource } from 'vue';
import type { Flow, LayoutOptions, LayoutSection, TileSpot } from './layout.ts';
import type { TileHit } from './reorder.ts';
import type { DayHead, GalleryHead } from './day-heads.ts';
import type { FrameEntry, GalleryEntry, GallerySection } from './sections.ts';

/** The space between tiles, rows and a head's lines, in px: mirrors `space(3)` of variables.sass. */
const GAP = 12;
/** The space between two groups: `space(10)`, clearly more than the 12 px inside a group and the hairline above its note. */
const SECTION_GAP = 40;
/** A group head's parts, in px, mirroring `lh(1)`, `space(1)`, `lh(2)` and `space(3)`: the meta line, the gap, one line of prompt, the gap below. */
const HEAD_META = 16;
const HEAD_ROW_GAP = 4;
const HEAD_LINE = 20;
const HEAD_BELOW = 12;
/** A day's heading is one line of text and the gap below it. */
const DAY_HEAD_HEIGHT = HEAD_LINE + HEAD_BELOW;
/** An upload's head has the meta line and no prompt. */
const UPLOAD_HEAD_HEIGHT = HEAD_META + HEAD_BELOW;
/** A part of a screen drawn above and below the view, so a fast scroll finds tiles ready. */
const OVERSCAN = 0.5;
/** Prefetch: the next page loads when the end of the loaded frames is closer than this many screens. */
const PREFETCH_SCREENS = 2;

/** What `useGalleryFlow` needs from the gallery. */
export interface GalleryFlowDeps {
  /** What the gallery draws: the studio's sections, with the block moved while a carry reorders. */
  sections: Readonly<Ref<readonly GallerySection[]>>;
  /** The paging of the list on screen: the next page loads while there is still a screen or two below the view. */
  paging: PagingState;
  /** What brings the gallery back to its top when it changes: another view starts at the top. */
  restartOn: readonly WatchSource[];
  /** The scroll area changed its size. */
  onResize: () => void;
  /** The view moved: a pointer that stands still is over other tiles now. */
  onMoved: () => void;
}

/** The state of the list's pages. */
interface PagingState {
  hasNext: Readonly<Ref<boolean>>;
  loadingNext: Readonly<Ref<boolean>>;
  failed: Readonly<Ref<boolean>>;
  /** A frame is carried: the list scrolls by itself and asks for pages as it goes. */
  carrying: Readonly<Ref<boolean>>;
  fetchNext: () => unknown;
}

/** The scroll area and what it measures. */
interface ScrollArea {
  scroller: Ref<HTMLElement | null>;
  canvas: Ref<HTMLElement | null>;
  width: Ref<number>;
  viewHeight: Ref<number>;
  scrollTop: Ref<number>;
  ratio: Ref<number>;
  onScroll: () => void;
}

/** The notes' state: which are opened with «Ще», which stand under tiles. */
interface NotesState {
  expanded: Ref<ReadonlySet<string>>;
  ruled: Readonly<Ref<ReadonlySet<string>>>;
}

type GalleryFlow = Flow<GalleryEntry, GalleryHead, NoteSummary>;

/** A tile's width over height: a frame's own, a waiting job's request. */
function aspectOf(entry: GalleryEntry): number {
  return entry.kind === 'frame' ? entry.width / entry.height : entry.aspect;
}

/** The head a section stands under: its request's (the prompt makes it taller) or its upload's, or none. */
function headOf(
  section: GallerySection,
  width: number,
): { head?: { height: number; item: TurnSummary | ImportSummary } } {
  if (section.turn !== undefined) {
    const lines = promptLines(section.turn.prompt, width);
    const height = HEAD_META + HEAD_ROW_GAP + lines * HEAD_LINE + HEAD_BELOW;
    return { head: { height, item: section.turn } };
  }
  return section.upload === undefined
    ? {}
    : { head: { height: UPLOAD_HEAD_HEIGHT, item: section.upload } };
}

/** What a layout section needs from its data section: the notes and the tiles, with their heights and aspects. */
function sectionOf(
  section: GallerySection,
  part: { key: string; entries: readonly GalleryEntry[]; day?: DayHead | undefined },
  width: number,
  notes: { expanded: ReadonlySet<string>; ruled: ReadonlySet<string> },
): LayoutSection<GalleryEntry, GalleryHead, NoteSummary> {
  return {
    key: part.key,
    ...(part.day === undefined ? {} : { day: { height: DAY_HEAD_HEIGHT, item: part.day } }),
    notes: section.notes.map((note) => ({
      key: `${note.id}#note`,
      height: noteHeight(
        { message: note.message, frames: note.frames.length, ruled: notes.ruled.has(note.id) },
        width,
        notes.expanded.has(note.id),
      ),
      item: note,
    })),
    ...headOf(section, width),
    entries: part.entries.map((entry) => ({
      key: entry.key,
      aspect: aspectOf(entry),
      item: entry,
    })),
  };
}

/**
 * The sections as the layout wants them: heads, notes and tiles with their heights and aspects. A day's heading stands above the
 * first request of the day (grouped) and the plain gallery is cut at its days, so the rows of a day end above the next heading:
 * the layout splits the data section, whose tiles keep their keys, order and reorder.
 */
function layoutOf(
  from: readonly GallerySection[],
  width: number,
  notes: { expanded: ReadonlySet<string>; ruled: ReadonlySet<string> },
  now: Date,
): LayoutSection<GalleryEntry, GalleryHead, NoteSummary>[] {
  const days = sectionDays(from);
  return from.flatMap((section) => {
    const runs = dayRuns(section, now);
    if (runs === null) {
      return [
        sectionOf(
          section,
          { key: section.key, entries: section.entries, day: days.get(section.key) },
          width,
          notes,
        ),
      ];
    }
    return runs.map((run, index) =>
      sectionOf(
        section,
        {
          key: index === 0 ? section.key : `${section.key}@${run.head.day}`,
          entries: run.entries,
          day: run.head,
        },
        width,
        notes,
      ),
    );
  });
}

/** The scroll area: its box, its position, and the observer that keeps the size current. */
function useScrollArea(onResize: () => void, onMoved: () => void): ScrollArea {
  const scroller = ref<HTMLElement | null>(null);
  const canvas = ref<HTMLElement | null>(null);
  const width = ref(0);
  const viewHeight = ref(0);
  const scrollTop = ref(0);
  const ratio = ref(1);
  let observer: ResizeObserver | undefined;

  /** The scroll area moved: what is drawn follows. */
  function onScroll(): void {
    scrollTop.value = scroller.value?.scrollTop ?? 0;
    onMoved();
  }

  let stopRatio: (() => void) | undefined;
  /**
   * The pixel ratio changes with the screen the window is on, the browser's zoom or the system's scale, with the box of the
   * scroll area unchanged: no resize tells it then, and the tiles would keep previews chosen for the old ratio. A query on the
   * current ratio tells when it stops holding; only then is it dropped and set again on the new ratio, so a change event that
   * leaves the ratio as it was (a query told for another reason) neither moves the previews nor adds a listener.
   */
  function followRatio(): void {
    if (typeof window.matchMedia !== 'function') {
      return;
    }
    const at = window.devicePixelRatio || 1;
    const query = window.matchMedia(`(resolution: ${String(at)}dppx)`);
    const changed = (): void => {
      const now = window.devicePixelRatio || 1;
      if (now === at) {
        return;
      }
      query.removeEventListener('change', changed);
      ratio.value = now;
      followRatio();
    };
    query.addEventListener('change', changed);
    stopRatio = () => {
      query.removeEventListener('change', changed);
    };
  }

  onMounted(() => {
    if (scroller.value !== null && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver((entries) => {
        const box = entries[0]?.contentRect;
        if (box !== undefined) {
          width.value = Math.floor(box.width);
          viewHeight.value = Math.floor(box.height);
          ratio.value = window.devicePixelRatio || 1;
        }
        onResize();
      });
      observer.observe(scroller.value);
    }
    followRatio();
  });
  onBeforeUnmount(() => {
    observer?.disconnect();
    stopRatio?.();
  });
  return { scroller, canvas, width, viewHeight, scrollTop, ratio, onScroll };
}

/** The notes' state: those opened with «Ще» take all their lines; one that stands under tiles starts with a hairline, one about no request stands alone. */
function useNotes(sections: Readonly<Ref<readonly GallerySection[]>>) {
  const expanded = ref<ReadonlySet<string>>(new Set());
  const ruled = computed(
    () =>
      new Set(
        sections.value
          .filter((section) => section.entries.length > 0)
          .flatMap((section) => section.notes.map((note) => note.id)),
      ),
  );

  function toggleNote(note: NoteSummary): void {
    const next = new Set(expanded.value);
    if (!next.delete(note.id)) {
      next.add(note.id);
    }
    expanded.value = next;
  }
  return { notes: { expanded, ruled } satisfies NotesState, toggleNote };
}

/** Now, set again at each local midnight, so «Сьогодні» and «Вчора» move on with the calendar while the gallery stays open. */
function useToday(): Readonly<Ref<Date>> {
  const today = ref(new Date());
  let timer: ReturnType<typeof setTimeout> | undefined;

  function arm(): void {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    timer = setTimeout(() => {
      today.value = new Date();
      arm();
    }, midnight.getTime() - now.getTime());
  }
  arm();
  onBeforeUnmount(() => {
    clearTimeout(timer);
  });
  return today;
}

/** The sections laid out into rows at the slider's height; «+» / «−» step that height to where the rows break differently. */
function useRows(
  sections: Readonly<Ref<readonly GallerySection[]>>,
  width: Readonly<Ref<number>>,
  notes: NotesState,
) {
  const view = useGalleryView();
  const today = useToday();
  const layoutSections = computed(() =>
    layoutOf(
      sections.value,
      width.value,
      { expanded: notes.expanded.value, ruled: notes.ruled.value },
      today.value,
    ),
  );
  const flowOptions = (): LayoutOptions => ({
    width: width.value,
    rowHeight: view.rowHeight,
    gap: GAP,
    sectionGap: SECTION_GAP,
  });
  const flow = computed(() => layoutFlow(layoutSections.value, flowOptions()));

  /** One press of the «+» (1) / «−» (-1) key (the toolbar has the slider only). */
  function stepRows(direction: 1 | -1): void {
    view.rowHeight = nextRowHeight(layoutSections.value, flowOptions(), direction, {
      min: ROW_MIN,
      max: ROW_MAX,
      step: ROW_STEP,
      least: ROW_KEY_STEP,
    });
  }
  /** Day headings stand in the flow: a group head under one says the time of day alone. */
  const dayHeaded = computed(() =>
    layoutSections.value.some((section) => section.day !== undefined),
  );
  return { flow, stepRows, dayHeaded };
}

/** The pages: the next one loads while there is still a screen or two below the view, and another view starts at the top. */
function usePages(area: ScrollArea, flow: Readonly<Ref<GalleryFlow>>, paging: PagingState) {
  watch(
    [
      area.scrollTop,
      area.viewHeight,
      () => flow.value.height,
      paging.hasNext,
      paging.loadingNext,
      paging.failed,
      paging.carrying,
    ],
    () => {
      // a failed page ends `loadingNext`, which would wake the next ask for ever: a retry and the stream's resume are the ways back
      if (
        area.viewHeight.value > 0 &&
        paging.hasNext.value &&
        !paging.loadingNext.value &&
        !paging.failed.value &&
        area.scrollTop.value + area.viewHeight.value * (1 + PREFETCH_SCREENS) >= flow.value.height
      ) {
        void paging.fetchNext();
      }
    },
    { flush: 'post' },
  );
}

/** Brings the gallery back to its top when any of `sources` changes. */
function useRestart(area: ScrollArea, sources: readonly WatchSource[]): void {
  watch([...sources], () => {
    if (area.scroller.value !== null) {
      area.scroller.value.scrollTop = 0;
    }
    area.scrollTop.value = 0;
  });
}

/** Where the tiles and notes are on screen, and the ways to bring one into view. */
function useTileFinder(area: ScrollArea, flow: Readonly<Ref<GalleryFlow>>) {
  const { scroller, canvas, viewHeight, onScroll } = area;

  /** The tile under a point of the screen in the layout drawn now (`ReorderDeps.hitAt`): `null` outside the scroll area. */
  function tileUnder(point: { x: number; y: number }): TileHit | null | undefined {
    const bounds = scroller.value?.getBoundingClientRect();
    if (
      bounds === undefined ||
      point.x < bounds.left ||
      point.x >= bounds.right ||
      point.y < bounds.top ||
      point.y >= bounds.bottom
    ) {
      return null;
    }
    const box = canvas.value?.getBoundingClientRect();
    const spot =
      box === undefined ? undefined : tileAt(flow.value, point.x - box.left, point.y - box.top);
    return spot === undefined || box === undefined
      ? undefined
      : { key: spot.place.key, left: box.left + spot.place.left, width: spot.place.width };
  }

  /** Scrolls the row of `spot` into view and, unless `focus` is false, puts keyboard focus on its tile once it is drawn. */
  function reveal(spot: TileSpot<GalleryEntry>, focus = true): void {
    if (scroller.value === null) {
      return;
    }
    scroller.value.scrollTop = scrollToReveal({
      scrollTop: scroller.value.scrollTop,
      viewHeight: viewHeight.value,
      top: spot.row.top,
      height: spot.row.height,
      margin: GAP,
    });
    onScroll();
    if (focus) {
      void nextTick(() => {
        for (const tile of scroller.value?.querySelectorAll<HTMLElement>('[data-tile-key]') ?? []) {
          if (tile.dataset.tileKey === spot.place.key) {
            tile.focus({ preventScroll: true });
          }
        }
      });
    }
  }

  /** The row and box of the first finished frame `wanted` picks in the flow, or undefined while it is not there. */
  function spotWhere(wanted: (entry: FrameEntry) => boolean): TileSpot<GalleryEntry> | undefined {
    for (const block of flow.value.blocks) {
      if (block.kind === 'row') {
        const place = block.tiles.find((tile) => tile.item.kind === 'frame' && wanted(tile.item));
        if (place !== undefined) {
          return { row: block, place };
        }
      }
    }
    return undefined;
  }

  /** Scrolls the note `id` to the top of the view; false while it is not in the flow. */
  function showNote(id: string): boolean {
    const block = flow.value.blocks.find((one) => one.kind === 'note' && one.item.id === id);
    if (block === undefined || scroller.value === null) {
      return false;
    }
    scroller.value.scrollTop = Math.max(0, block.top - GAP);
    onScroll();
    return true;
  }
  return { tileUnder, reveal, spotWhere, showNote };
}

/**
 * The gallery's geometry: the scroll area and its size, the sections laid out into rows (`layoutFlow`) and cut to what is in view,
 * the row height the slider and the «+» / «−» keys set, the pages loaded as the view nears the end, and the ways to bring a tile or
 * a note into view. Call it in `setup`; the template binds `scroller` and `canvas` and draws `shown`.
 */
export function useGalleryFlow({
  sections,
  paging,
  restartOn,
  onResize,
  onMoved,
}: GalleryFlowDeps) {
  const area = useScrollArea(onResize, onMoved);
  const { notes, toggleNote } = useNotes(sections);
  const { flow, stepRows, dayHeaded } = useRows(sections, area.width, notes);
  // on the phone a pinch steps the rows as the key does: the same steps, one per spread or close
  usePinchRows(area.scroller, stepRows);
  usePages(area, flow, paging);
  useRestart(area, restartOn);

  const range = computed(() =>
    blockRange(
      flow.value,
      area.scrollTop.value - area.viewHeight.value * OVERSCAN,
      area.scrollTop.value + area.viewHeight.value * (1 + OVERSCAN),
    ),
  );
  /** The blocks in the DOM: those near the view. */
  const shown = computed(() => flow.value.blocks.slice(range.value.first, range.value.last + 1));

  return {
    scroller: area.scroller,
    canvas: area.canvas,
    width: area.width,
    ratio: area.ratio,
    onScroll: area.onScroll,
    flow,
    shown,
    dayHeaded,
    ruledNotes: notes.ruled,
    expandedNotes: notes.expanded,
    toggleNote,
    stepRows,
    ...useTileFinder(area, flow),
  };
}
