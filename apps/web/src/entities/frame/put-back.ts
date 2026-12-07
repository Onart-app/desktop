import { shallowRef } from 'vue';

import type { FrameId } from '@onart/contracts';
import type { Ref, ShallowRef } from 'vue';
import type { Selection } from './selection.ts';

/** What `usePutBack` gives the frame store. */
export interface PutBack {
  /**
   * The frames the undos of a «У кошик» series have selected so far (the next undo of the series adds to them). Any selection the
   * user makes ends the series.
   */
  putBack: Readonly<ShallowRef<ReadonlySet<FrameId>>>;
  /** Takes `next` as the selection; `kept` are the frames of an undo series it keeps (none: the series ends). */
  choose: (next: Selection, kept?: readonly FrameId[]) => void;
}

/** The frames an undo series keeps selected, and the one way to set the selection that ends the series. */
export function usePutBack(selection: Ref<Selection>): PutBack {
  const putBack = shallowRef<ReadonlySet<FrameId>>(new Set());
  return {
    putBack,
    choose: (next, kept = []) => {
      putBack.value = new Set(kept);
      selection.value = next;
    },
  };
}
