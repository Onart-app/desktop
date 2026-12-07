import { tidyEntries } from '../../shared/ui/index.ts';

import type { FrameActionId } from '../../features/frame-actions/index.ts';
import type { IconName, MenuEntry, MenuItem } from '../../shared/ui/index.ts';

/** Where a bar button stands: the leading group from the left, or the end group (votes, «Обране», trash, «⋯») at the right edge, so the thumb finds them where it left them. */
type Zone = 'lead' | 'end';

/** A frame action that may stand in the phone's bar: its zone, and its rank (the lower the rank, the longer it stays in the bar as the width shrinks). */
interface BarRow {
  id: FrameActionId;
  zone: Zone;
  rank: number;
}

/** The bar's actions in the order they are drawn, the leading group in the desktop footer's order (ref, prompt, variants, detail, 2048, cut-out; «Правити» and «Правити ділянку» stay in «⋯», the latter floating over the picture); every other row of the viewer's menu lives in «⋯» only. */
const BAR: readonly BarRow[] = [
  { id: 'ref', zone: 'lead', rank: 5 },
  { id: 'prompt', zone: 'lead', rank: 6 },
  { id: 'variants', zone: 'lead', rank: 7 },
  { id: 'detail', zone: 'lead', rank: 8 },
  { id: 'upscale', zone: 'lead', rank: 9 },
  { id: 'cutout', zone: 'lead', rank: 10 },
  { id: 'like', zone: 'end', rank: 2 },
  { id: 'dislike', zone: 'end', rank: 3 },
  { id: 'favorite', zone: 'end', rank: 4 },
  { id: 'trash', zone: 'end', rank: 0 },
  { id: 'restore', zone: 'end', rank: 0 },
  { id: 'purge', zone: 'end', rank: 1 },
];

/** What the bar draws of a pickable row of the menu: only a delete-for-good row is red there («Видалити назавжди» of the trash and the session's «Видалити»; the move to the trash is the menu's red row, the bar's own is plain). */
export type BarEntry = MenuItem & { value: FrameActionId; icon: IconName };

/** The viewer's entries split for one width: the two groups of buttons and what «⋯» holds. */
export interface PreviewBar {
  /** The buttons from the left edge, in drawing order. */
  lead: readonly BarEntry[];
  /** The buttons at the right edge before «⋯», in drawing order. */
  end: readonly BarEntry[];
  /** «⋯»: every row that is not a button, in the viewer menu's own order and groups; empty when «⋯» is not needed. */
  more: readonly MenuEntry[];
}

/**
 * How many slots a bar row of `width` px holds when one slot is `slotWidth` px, measured off a rendered slot so that the
 * stylesheet's touch target stays the only owner of the size; a row or slot not measured yet (0) holds all there are.
 */
export function barSlots(width: number, slotWidth: number): number {
  return width > 0 && slotWidth > 0 ? Math.floor(width / slotWidth) : Number.POSITIVE_INFINITY;
}

const isRow = (entry: MenuEntry): entry is MenuItem =>
  typeof entry !== 'string' && 'value' in entry;

/**
 * Splits the viewer's one list of entries (`previewMenuEntries`) into the phone's bar and its «⋯» for a bar of `slots`
 * slots (`barSlots`): «⋯» takes one slot, the rest go to the entries the bar knows (`BAR`) that the frame offers,
 * the most important first, and every other entry — what does not fit and what never fits — stays in «⋯» in the
 * menu's order. A row another task adds to the list lands in «⋯» at once and in the bar once it has a row in `BAR`.
 */
export function splitBar(entries: readonly MenuEntry[], slots: number): PreviewBar {
  const offered = BAR.filter((row) =>
    entries.some((entry) => isRow(entry) && entry.value === row.id),
  );
  const room = Math.max(slots - 1, 0);
  const kept = new Set(
    [...offered]
      .sort((a, b) => a.rank - b.rank)
      .slice(0, room)
      .map((row) => row.id),
  );
  const pick = (zone: Zone): BarEntry[] =>
    offered
      .filter((row) => row.zone === zone && kept.has(row.id))
      .flatMap((row) => {
        const entry = entries.find((one) => isRow(one) && one.value === row.id);
        return entry !== undefined && isRow(entry) && entry.icon !== undefined
          ? [{ ...entry, value: row.id, icon: entry.icon, danger: entry.icon === 'delete-forever' }]
          : [];
      });
  // a divider the bar leaves at an edge or doubled goes with `tidyEntries`, the menu's own rule
  const more = tidyEntries(
    entries.filter((entry) => !(isRow(entry) && kept.has(entry.value as FrameActionId))),
  );
  return { lead: pick('lead'), end: pick('end'), more };
}

/** The icon a toggle is drawn with (`c-icon-button` swaps in the filled one itself while `pressed`). */
const RESTING: Partial<Record<IconName, IconName>> = {
  'thumb-up-filled': 'thumb-up',
  'thumb-down-filled': 'thumb-down',
  'favorite-filled': 'favorite',
};

/** The rows that are toggles: they always say whether they are pressed. */
const TOGGLES: ReadonlySet<FrameActionId> = new Set<FrameActionId>(['like', 'dislike', 'favorite']);

/** A bar button's icon and, for a toggle, whether it is pressed (a voted frame's menu row carries the filled thumb). */
export function barButton(entry: BarEntry): { icon: IconName; pressed: boolean | undefined } {
  const resting = RESTING[entry.icon];
  return {
    icon: resting ?? entry.icon,
    pressed: TOGGLES.has(entry.value) ? resting !== undefined : undefined,
  };
}
