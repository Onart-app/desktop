import { computed } from 'vue';

import { useComposer } from './composer.ts';
import { useDraftStore } from './draft-store.ts';
import { choiceLongSide } from './profiles.ts';

import type { SizeContext } from './size.ts';

/**
 * What the size controls share: the draft, the size math's context — the model's `limits` and the
 * built-in profile's `longSide`, absent for a model with no `limits` — and the profile's own «Розмір» (a saved profile's
 * `longSide`, else its built-in profile's).
 */
export function useSizeContext() {
  const composer = useComposer();
  const draft = useDraftStore();
  const context = computed<SizeContext | undefined>(() => {
    const limits = composer.info.value?.limits;
    const choice = composer.choice.value;
    return limits === undefined || choice === undefined
      ? undefined
      : { limits, longSide: choice.base.longSide };
  });
  const profileBase = computed(() => {
    const choice = composer.choice.value;
    return choice === undefined ? undefined : choiceLongSide(choice);
  });
  return { composer, draft, context, profileBase };
}
