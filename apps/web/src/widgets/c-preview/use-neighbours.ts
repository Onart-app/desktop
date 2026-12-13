import { useQueryClient } from '@tanstack/vue-query';
import { computed, shallowRef, watch } from 'vue';

import { heirAfterRemoval, useFrameStore, useNewestLanded } from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { frameFileUrl } from '../../shared/lib/index.ts';
import { stepOrder } from './preview-order.ts';

import { isMainFrame } from '@onart/contracts';

import type { Frame, FrameId } from '@onart/contracts';
import type { Ref } from 'vue';

/** What the neighbours are told of the viewer. */
export interface NeighboursSource {
  /** The open frame; null while the viewer is closed. */
  frameId: () => FrameId | null;
  /** The open frame's record, once it is in. */
  frame: () => Frame | undefined;
  /** The open frame's card's main: a version that is not main stands in the gallery where the card does. */
  mainId: () => FrameId | undefined;
  /** The phone fetches the 1600 px previews of the neighbours, the desktop their originals. */
  phone: Readonly<Ref<boolean>>;
}

/**
 * The neighbours' images and data are fetched ahead, so a step shows at once: on the desktop their originals,
 * decoded, only the two around the open frame kept (a decoded 4096² bitmap is 64 MiB); on the phone the 1600 px previews.
 */
function usePrefetched(
  previous: Readonly<Ref<FrameId | undefined>>,
  next: Readonly<Ref<FrameId | undefined>>,
  phone: Readonly<Ref<boolean>>,
): void {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const prefetched = new Set<string>();
  const originals = new Map<FrameId, HTMLImageElement>();

  /** Starts fetching and decoding a frame's original; the returned image keeps the decoded bitmap alive. */
  function fetchOriginal(id: FrameId): HTMLImageElement {
    const image = new Image();
    image.src = frameFileUrl(id);
    if (typeof image.decode === 'function') {
      image.decode().catch(() => undefined);
    }
    return image;
  }

  watch(
    [previous, next, phone],
    ([before, after, onPhone]) => {
      const neighbours = [before, after].filter((id): id is FrameId => id !== undefined);
      for (const id of neighbours) {
        if (onPhone) {
          const url = frameFileUrl(id, { w: 1600 });
          if (!prefetched.has(url)) {
            prefetched.add(url);
            new Image().src = url;
          }
        } else if (!originals.has(id)) {
          originals.set(id, fetchOriginal(id));
        }
        queryClient.query(orpc.frames.get.queryOptions({ input: { id } })).catch(() => undefined);
      }
      for (const id of [...originals.keys()]) {
        if (onPhone || !neighbours.includes(id)) {
          originals.delete(id);
        }
      }
    },
    { immediate: true },
  );
}

/**
 * The open frame's neighbours in the gallery's order: `previous` and `next` (undefined at the ends; `previousShown` and `nextShown` the frame
 * each card opens on once its history is known: its newest landed version), `heir` (who takes its place when it goes) and the counter «2 / 5» (empty
 * when the frame is not in the order). The order the gallery had while it held the open frame is kept: a dislike takes the frame out
 * of the list, not out of the viewer. The neighbours are fetched ahead (`usePrefetched`).
 */
export function useNeighbours({ frameId, frame, mainId, phone }: NeighboursSource) {
  const frames = useFrameStore();
  // the open frame's place in the gallery: a version that is not its card's main stands where the card does, by the main's id
  const place = computed<FrameId | null>(() => {
    const open = frame();
    return frameId() === null || open === undefined || isMainFrame(open)
      ? frameId()
      : (mainId() ?? frameId());
  });
  const keptOrder = shallowRef<readonly FrameId[]>([]);
  watch(
    [() => frames.order, place],
    ([order, id]) => {
      if (id !== null && order.includes(id)) {
        keptOrder.value = order;
      }
    },
    { immediate: true, flush: 'sync' },
  );
  const order = computed(() => stepOrder(frames.order, keptOrder.value, frameId(), place.value));
  const index = computed(() => (place.value === null ? -1 : order.value.indexOf(place.value)));
  const previous = computed(() => (index.value > 0 ? order.value[index.value - 1] : undefined));
  const next = computed(() => (index.value >= 0 ? order.value[index.value + 1] : undefined));
  const counter = computed(() =>
    index.value < 0 ? '' : `${String(index.value + 1)} / ${String(order.value.length)}`,
  );
  // a neighbour card opens on its newest version, so that is the picture fetched ahead and the one a swipe slides in
  const previousNewest = useNewestLanded(previous);
  const nextNewest = useNewestLanded(next);
  const previousShown = computed(() => previousNewest.value ?? previous.value);
  const nextShown = computed(() => nextNewest.value ?? next.value);
  usePrefetched(previousShown, nextShown, phone);
  // the frame the viewer leaves for when the open one goes: the gallery's rule for where a cursor goes after a delete
  const heir = computed(() =>
    place.value === null ? undefined : heirAfterRemoval(order.value, new Set([place.value])),
  );
  return { previous, next, previousShown, nextShown, counter, heir };
}
