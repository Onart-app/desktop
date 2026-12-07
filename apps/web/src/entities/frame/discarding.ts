import { computed, shallowRef } from 'vue';

import type { FrameId } from '@onart/contracts';

/**
 * The frames whose delete waits for its toast's «Скасувати» (the anonymous session): `hide` takes them off every view
 * at once (the gallery leaves them out of its sections, whatever the lists say meanwhile), `show` lets the lists speak for them
 * again, when the delete was undone or is over. A version deleted alone (`versionOnly`) is in `discarding` for the card's
 * history, which draws it as an erased stub, but not in `tiles`: its card lives on, so the gallery keeps the card's tile (the main
 * one included). The frame store holds one.
 */
export function useDiscarding() {
  const discarding = shallowRef<ReadonlySet<FrameId>>(new Set());
  const stubs = shallowRef<ReadonlySet<FrameId>>(new Set());
  /** The frames the gallery leaves out: those hidden whole, not the versions hidden alone. */
  const tiles = computed<ReadonlySet<FrameId>>(
    () => new Set([...discarding.value].filter((id) => !stubs.value.has(id))),
  );

  /** Takes `ids` off the views; `versionOnly`: only the card's history draws them gone, the gallery's tile stays. */
  function hide(ids: readonly FrameId[], options: { versionOnly?: boolean } = {}): void {
    discarding.value = new Set([...discarding.value, ...ids]);
    if (options.versionOnly === true) {
      stubs.value = new Set([...stubs.value, ...ids]);
    }
  }

  /** Lets the gallery list `ids` again. */
  function show(ids: readonly FrameId[]): void {
    const gone = new Set(ids);
    discarding.value = new Set([...discarding.value].filter((id) => !gone.has(id)));
    stubs.value = new Set([...stubs.value].filter((id) => !gone.has(id)));
  }

  return { discarding, tiles, hide, show };
}
