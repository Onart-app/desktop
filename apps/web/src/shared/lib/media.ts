import { onScopeDispose, ref } from 'vue';

import type { Ref } from 'vue';

/** The `tablet` breakpoint of variables.sass: below it one side panel shows at a time, over the gallery. */
export const TABLET_QUERY = '(max-width: 1023px)';
/** The `compact` breakpoint of variables.sass: below it the left panel starts collapsed. */
export const COMPACT_QUERY = '(max-width: 1279px)';
/** A device with no hover (a finger): hints and copy-on-tap go by it. */
export const TOUCH_QUERY = '(hover: none)';

/** Whether the viewport matches `query` right now (false where `matchMedia` is missing). */
export function matchesNow(query: string): boolean {
  return typeof matchMedia === 'function' && matchMedia(query).matches;
}

/**
 * A ref that follows a media query (a breakpoint of the layout) for as long as the calling
 * effect scope lives. Where `matchMedia` is missing it stays `false`.
 */
export function useMediaQuery(query: string): Ref<boolean> {
  const matches = ref(matchesNow(query));
  if (typeof matchMedia !== 'function') {
    return matches;
  }
  const list = matchMedia(query);
  const update = (event: { matches: boolean }): void => {
    matches.value = event.matches;
  };
  list.addEventListener('change', update);
  onScopeDispose(() => {
    list.removeEventListener('change', update);
  });
  return matches;
}
