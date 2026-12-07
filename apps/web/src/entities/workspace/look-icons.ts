import { WORKSPACE_ICONS } from '@onart/contracts';
import { computed, ref, watch } from 'vue';

import { useEndReached } from '../../shared/lib/index.ts';
import { LOOK_COLUMNS } from './look-keys.ts';
import { searchMaterialIcons, searchWorkspaceIcons } from './look.ts';
import { useMaterialIcons } from './queries.ts';

import type { Arrow } from '../../shared/lib/index.ts';
import type { WorkspaceIcon } from '@onart/contracts';

/** How many icons the picker draws at first and adds each time the end of its grid comes into view: six rows. */
const ICON_PAGE = 6 * LOOK_COLUMNS;

/** How many icons the first draw holds: a page, or more to end the row of the chosen icon, so it is on screen when the picker opens. */
function firstDraw(chosenAt: number): number {
  return Math.max(ICON_PAGE, Math.ceil((chosenAt + 1) / LOOK_COLUMNS) * LOOK_COLUMNS);
}

/** Where the Material set stands: its list on the way, there, or out of reach (the studio is offline and keeps none). */
type MaterialState = 'loading' | 'ready' | 'offline';

/**
 * The icon picker's search and pages: `query` narrows the project's own icons by their word and name, then the Material set by its names
 * and tags; `materialState` says where that list stands. `drawn` is the part of the
 * result the grid holds (a page at first, the next one as `end`, the marker below the grid, comes into view; a new query starts over
 * at the first page), `grow` adds the next page when an arrow key is about to leave the drawn part. The chosen icon (read once, as the
 * picker opens) is inside the first draw.
 */
export function useLookIcons(chosen: () => WorkspaceIcon, open: () => boolean) {
  const query = ref('');
  const material = useMaterialIcons(open);
  const found = computed<readonly WorkspaceIcon[]>(() => [
    ...searchWorkspaceIcons(query.value, WORKSPACE_ICONS),
    ...searchMaterialIcons(query.value, material.data.value ?? []),
  ]);
  const materialState = computed<MaterialState>(() =>
    material.isError.value ? 'offline' : material.data.value === undefined ? 'loading' : 'ready',
  );
  const shown = ref(firstDraw(found.value.indexOf(chosen())));
  const drawn = computed(() => found.value.slice(0, shown.value));
  const more = computed(() => shown.value < found.value.length);
  const end = ref<HTMLElement | null>(null);

  function nextPage(): void {
    if (more.value) {
      shown.value += ICON_PAGE;
    }
  }
  watch(query, () => {
    shown.value = ICON_PAGE;
  });
  // the list of Material arrives after the picker opened: a chosen Material icon is brought into the draw then
  watch(
    () => material.data.value,
    (list) => {
      if (list !== undefined) {
        shown.value = Math.max(shown.value, firstDraw(found.value.indexOf(chosen())));
      }
    },
  );
  useEndReached(end, () => [shown.value, found.value], nextPage);

  /**
   * An arrow key pressed on the drawn icon `index`: when it would step past the drawn part (down in the last row, right on the last
   * icon) the next page is drawn first. Returns whether it was.
   */
  function grow(key: Arrow | null, index: number): boolean {
    const past = key === 'down' ? index + LOOK_COLUMNS : key === 'right' ? index + 1 : 0;
    if (!more.value || past < drawn.value.length) {
      return false;
    }
    nextPage();
    return true;
  }

  return { query, drawn, more, end, grow, materialState };
}
