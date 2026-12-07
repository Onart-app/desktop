import { w } from '../../shared/i18n/index.ts';
import { cardIdOf } from '@onart/contracts';
import { useQueryClient } from '@tanstack/vue-query';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { useFrameStore } from '../../entities/frame/index.ts';
import { useProjectScope } from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { isEditable } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { revealStep } from './reveal-frame.ts';
import { useGalleryView } from './view-store.ts';
import { hidesFrames } from './vote-view.ts';

import type { Frame, FrameId } from '@onart/contracts';
import type { Ref } from 'vue';
import type { useGalleryData } from './gallery-data.ts';
import type { Flow, TileSpot } from './layout.ts';
import type { FrameEntry, GalleryEntry } from './sections.ts';
import type { RevealRequest, RevealStep } from './reveal-frame.ts';

/** How long the note a toast pointed at stays highlighted, in ms. */
const NOTE_PULSE_MS = 1600;

/** What `useGalleryReveal` needs from the gallery. */
export interface GalleryRevealDeps {
  data: ReturnType<typeof useGalleryData>;
  flow: Readonly<Ref<Flow<GalleryEntry, unknown, unknown>>>;
  /** The row and box of the first finished frame that `wanted` picks, or undefined while it is not in the flow. */
  spotWhere: (wanted: (entry: FrameEntry) => boolean) => TileSpot<GalleryEntry> | undefined;
  /** Scrolls the row of a tile into view and, unless `focus` is false, focuses the tile. */
  reveal: (spot: TileSpot<GalleryEntry>, focus?: boolean) => void;
  /** Scrolls a note to the top of the view; false while it is not in the flow. */
  showNote: (id: string) => boolean;
  /** The cursor goes to the tile `key`. */
  cursorTo: (key: string) => void;
  /** A finger drives the gallery: a frame brought into view gets no ring. */
  touch: Readonly<Ref<boolean>>;
}

/** «Показати» on the toast of a new note: once the note is in the flow, scroll to it and pulse it. */
function useNotePulse({ flow, showNote }: GalleryRevealDeps): Readonly<Ref<string | null>> {
  const view = useGalleryView();
  const pulseNote = ref<string | null>(null);
  let pulseTimer = 0;
  watch(
    [() => view.revealNote, flow],
    () => {
      const id = view.revealNote;
      if (id === null || !showNote(id)) {
        return;
      }
      view.revealNote = null;
      pulseNote.value = id;
      clearTimeout(pulseTimer);
      pulseTimer = window.setTimeout(() => {
        pulseNote.value = null;
      }, NOTE_PULSE_MS);
    },
    { flush: 'post' },
  );
  onBeforeUnmount(() => {
    clearTimeout(pulseTimer);
  });
  return pulseNote;
}

/**
 * «Відкрити в колекції»: the page opened the frame's project and left the request in the view; the card's tile is brought into view
 * (paging on until it comes, widening a filter that hides it) and selected, so it is seen where it is.
 */
function useCardReveal(deps: GalleryRevealDeps): void {
  const { data, flow, spotWhere, reveal, cursorTo } = deps;
  const store = useFrameStore();
  const view = useGalleryView();
  const scope = useProjectScope();

  /** Does what `step` says about the card of `request`; the request is done once it is shown or given up. */
  function follow(step: RevealStep, spot: TileSpot<GalleryEntry> | undefined): void {
    if (step === 'show' && spot !== undefined) {
      if (spot.place.item.kind === 'frame') {
        store.select([spot.place.item.id]);
      }
      cursorTo(spot.place.key);
      reveal(spot, false);
    } else if (step === 'fetch') {
      void data.fetchNext();
    } else if (step === 'relax') {
      view.filter = 'all';
      view.author = 'all';
    } else if (step === 'give-up' && !data.failed.value) {
      // a list that failed has its state on screen; the toast is for a frame that is truly not in the project
      showToast({ text: w().web.widgets.cGallery.revealMissing });
    }
    if (step === 'show' || step === 'give-up') {
      view.revealFrame = null;
    }
  }

  function stepOf(request: RevealRequest, found: boolean): RevealStep {
    return revealStep({
      inProject: scope.projectId.value === request.projectId,
      found,
      loading: data.loading.value || data.loadingNext.value,
      failed: data.failed.value,
      hasNext: data.hasNext.value,
      narrowed: hidesFrames(view.filter) || view.author !== 'all',
    });
  }

  watch(
    [
      () => view.revealFrame,
      scope.projectId,
      flow,
      data.loading,
      data.hasNext,
      data.loadingNext,
      data.failed,
      () => view.filter,
      () => view.author,
    ],
    ([request]) => {
      if (request !== null) {
        const spot = spotWhere((entry) => entry.cardId === request.card);
        follow(stepOf(request, spot !== undefined), spot);
      }
    },
    { flush: 'post' },
  );
  // the view was left before the frame came (Back, another project): the request is stale, or it would fire on the next visit to the project
  watch(scope.projectId, (id) => {
    if (view.revealFrame !== null && view.revealFrame.projectId !== id) {
      view.revealFrame = null;
    }
  });
}

/**
 * The viewer was closed on a frame: it is the gallery's cursor now and, with a pointer, its selection, so the next key acts on it and
 * not on the tile the viewer was opened from. A version that is not its card's main is not on a tile: the card's tile takes the cursor
 * (the viewer's record of the frame names its card). A frame this view does not hold (another view, a page not loaded) leaves the
 * gallery as it is.
 */
function useViewedFrame({ spotWhere, reveal, cursorTo, touch }: GalleryRevealDeps): void {
  const store = useFrameStore();
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();

  function showViewed(id: FrameId): void {
    const viewed = queryClient.getQueryData<Frame>(
      orpc.frames.get.key({ input: { id }, type: 'query' }),
    );
    const card = viewed === undefined ? undefined : cardIdOf(viewed);
    const spot = spotWhere((entry) => entry.id === id || entry.cardId === card);
    if (spot?.place.item.kind !== 'frame') {
      return;
    }
    cursorTo(spot.place.key);
    if (!touch.value) {
      store.select([spot.place.item.id]);
    }
    // a hand-off (the parameters panel's prompt took the focus as the viewer closed) is not taken back by the tile
    reveal(spot, !touch.value && !isEditable(document.activeElement));
  }

  let stopIntents: (() => void) | undefined;
  onMounted(() => {
    stopIntents = store.onIntent((intent) => {
      if (intent.kind === 'show') {
        showViewed(intent.id);
      }
    });
  });
  onBeforeUnmount(() => {
    stopIntents?.();
  });
}

/**
 * The ways the rest of the studio points the gallery at something: a note («Показати» on its toast), a card in its project
 * («Відкрити в колекції») and the frame the viewer was closed on. Call it in `setup`.
 */
export function useGalleryReveal(deps: GalleryRevealDeps) {
  const pulseNote = useNotePulse(deps);
  useCardReveal(deps);
  useViewedFrame(deps);
  return { pulseNote };
}
