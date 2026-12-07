import { w } from '../i18n/index.ts';
import { otherSide } from '@onart/contracts';
import { readonly, ref } from 'vue';

import type { Side } from '@onart/contracts';

const shown = ref<Side>('normal');

/**
 * The side the window shows: `session` while the anonymous session is on screen, `normal` for every other workspace. The one
 * owner of the fact: the API client sends it with every call, the event stream follows it, and the per-side stores read it. A page
 * that shows a workspace says so through `showSide`.
 */
export const shownSide = readonly(shown);

/** Says which side the window shows now. */
export function showSide(side: Side): void {
  shown.value = side;
}

/** What the shown side calls the other one in a menu's single opaque row: «Анонімний сеанс» on the normal side, «Звичайні простори» in the session. */
export function otherSideName(): string {
  return w().common.sideNames[otherSide(shown.value)];
}
