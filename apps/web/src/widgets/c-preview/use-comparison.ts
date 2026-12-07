import { skipToken, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';

import {
  cachedFrame,
  canHoldTransparency,
  frameFileName,
  frameNames,
} from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { frameFileUrl } from '../../shared/lib/index.ts';
import { nudgeSplit, SPLIT_START } from '../../shared/ui/index.ts';
import { useCompareSides } from './use-compare-sides.ts';
import { useFrameModel } from './use-frame-actions.ts';

import type { ComputedRef } from 'vue';
import type { CompareMode } from '../../shared/ui/index.ts';
import type { SidesSource } from './use-compare-sides.ts';
import type { Frame, FrameId } from '@onart/contracts';

/** What the comparison reads of the viewer and what it asks of it. */
export interface ComparisonSource extends SidesSource {
  /** The viewer is asked to show `id`, with `against` as the comparison of the two (the route is replaced). */
  open: (id: FrameId, against: FrameId) => void;
}

/**
 * The comparison the card's history opens: the version on screen is remembered, and leaving the comparison (Esc, «Назад») returns to it,
 * whichever side it ends on after a swap. A comparison of selected frames leaves the viewer instead (`returnTo` is null).
 */
function useVersionCompare(source: ComparisonSource, comparing: ComputedRef<boolean>) {
  const cameFrom = ref<FrameId | null>(null);
  watch(comparing, (on) => {
    if (!on) {
      cameFrom.value = null;
    }
  });
  return {
    /** The history's Ctrl+click: the comparison of the version on screen (A) with `other` (B). */
    compareVersions(shown: FrameId, other: FrameId): void {
      cameFrom.value = shown;
      source.open(shown, other);
    },
    /** The frame a leaving returns to, while a comparison the history opened is on. */
    returnTo: computed(() => (comparing.value ? cameFrom.value : null)),
  };
}

/**
 * The comparison of two frames in the viewer: B's record and its column's names, B as the stage takes it, the mode, where the
 * border of «Шторка» stands, the swap of A and B and B's vote. A new comparison starts in «Шторка» with the border in the middle (the
 * viewer outlives one comparison); the border and the mode stay while the user swaps and switches.
 */
export function useComparison(source: ComparisonSource) {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  // B's size and whether it can hold transparency come from its record; its pictures need only its id
  const againstQuery = useQuery(
    orpc.frames.get.queryOptions({
      input: computed(() => {
        const id = source.againstId();
        return source.frameId() === null || id === null ? skipToken : { id };
      }),
      placeholderData: () => {
        const id = source.againstId();
        return id === null ? undefined : cachedFrame(queryClient, orpc, id);
      },
    }),
  );
  const comparing = computed(() => source.frameId() !== null && source.againstId() !== null);

  /** B's record, once it is in. */
  const againstFrame = computed<Frame | undefined>(() =>
    againstQuery.data.value?.id === source.againstId() ? againstQuery.data.value : undefined,
  );
  const againstModel = useFrameModel(againstFrame);
  /** B's column of the side panel: the display names of its model and profile, and its file name. */
  const namesB = computed(() => frameNames(againstModel.value, againstFrame.value));
  const titleB = computed(() =>
    againstFrame.value === undefined
      ? w().web.widgets.cPreview.frame
      : frameFileName(againstFrame.value),
  );

  /** B as the stage takes it: its pictures at once, its shape and its checkerboard once the record is in. */
  const stageAgainst = computed(() => {
    const id = source.againstId();
    if (id === null || source.frameId() === null) {
      return undefined;
    }
    const record = againstFrame.value;
    return {
      key: id,
      src: frameFileUrl(id),
      standIn: frameFileUrl(id, { w: 768 }),
      size: record === undefined ? undefined : { width: record.width, height: record.height },
      checker: record !== undefined && canHoldTransparency(record),
    };
  });
  const mode = ref<CompareMode>('curtain');
  // where the border of «Шторка» stands, 0 to 1 of the picture's width
  const split = ref(SPLIT_START);
  watch(comparing, (on) => {
    if (on) {
      mode.value = 'curtain';
      split.value = SPLIT_START;
    }
  });

  /** ← / → in the comparison: the border of «Шторка» moves by 5 % (`fine`, with Shift: 1%); «Поруч» has none. */
  function nudgeBorder(direction: -1 | 1, fine: boolean): void {
    if (comparing.value && mode.value === 'curtain') {
      split.value = nudgeSplit(split.value, direction, fine);
    }
  }

  /** The footer's swap: B becomes the open frame and A the second one (the route is replaced). */
  function swapFrames(): void {
    const a = source.frameId();
    const b = source.againstId();
    if (a !== null && b !== null) {
      source.open(b, a);
    }
  }

  const sides = useCompareSides({ source, comparing, againstFrame });

  return {
    comparing,
    againstFrame,
    namesB,
    titleB,
    stageAgainst,
    mode,
    split,
    nudgeBorder,
    swapFrames,
    ...useVersionCompare(source, comparing),
    ...sides,
  };
}
