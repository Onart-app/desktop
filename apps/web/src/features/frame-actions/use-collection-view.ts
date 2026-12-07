import { computed, ref } from 'vue';

import { useCollection, useCollectionActs } from '../../entities/collection/index.ts';
import { openCollection, useProjectScope } from '../../entities/project/index.ts';

import type { FrameId } from '@onart/contracts';
import type { PressPoint } from '../../shared/lib/index.ts';

/** Where the list «До добірки…» opens and what it puts: fixed when it was asked for. */
interface CollectAsk {
  readonly ids: readonly FrameId[];
  readonly point: PressPoint;
  readonly byTouch: boolean;
}

/**
 * The gallery's and the viewer's share of the collections: which collection's view is open (`id`, `current`, its name for the toolbar), the
 * list «До добірки…» (`ask` opens it at a point for some frames; `asked` and `open` are what `c-collect-menu` takes) and «Прибрати з
 * колекції» (`uncollect`, only inside a collection's own view). Call it in `setup`.
 */
export function useCollectionView() {
  const scope = useProjectScope();
  const id = computed(() => openCollection(scope));
  const current = useCollection(id);
  const acts = useCollectionActs();
  const asked = ref<CollectAsk | null>(null);
  const open = ref(false);

  return {
    id,
    current,
    asked,
    open,
    /** Opens the list of collections at `point` for `ids`. */
    ask(ids: readonly FrameId[], point: PressPoint, byTouch: boolean): void {
      asked.value = { ids: [...ids], point, byTouch };
      open.value = true;
    },
    /** Takes `ids` out of the collection that is open; does nothing in any other view. */
    uncollect(ids: readonly FrameId[]): void {
      const collection = current.value;
      if (collection !== undefined) {
        void acts.take(collection, ids);
      }
    },
  };
}
