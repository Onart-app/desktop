/** A control of the gallery toolbar that can move into the row's «⋯». */
export type ToolbarControl = 'search' | 'vote' | 'group' | 'author' | 'rowHeight' | 'empty';

/**
 * The order in which controls leave the row for the «⋯», the first to go first: the least important leaves first and the
 * most important stays on view: the row height
 * (its keys and the pinch remain), the author filter, the grouping switch, the vote filter, then the trash view's «Очистити
 * кошик» (the one action of that view: it leaves only when even the name would be squeezed). The «⋯» menu has its own order
 * (`toolbarMenuEntries`).
 */
const LEAVING_ORDER: readonly ToolbarControl[] = [
  'rowHeight',
  'author',
  'group',
  'vote',
  'search',
  'empty',
];

/**
 * The first-paint fallback for what the row has not measured yet, px (the row measures its own parts from the DOM, so the
 * stylesheet stays the only owner of a size: `ToolbarMeasure`). Only a part never seen in the row — the «⋯» before it is
 * drawn — or a row with no layout falls back to these.
 */
export const SLOT = {
  /** The row's left and right padding together. */
  padding: 40,
  /** The gap between two parts of the row. */
  gap: 12,
  /** The project's name keeps at least this much. */
  title: 120,
  /** The «⋯» icon button. */
  more: 36,
  /** The search icon button. */
  search: 36,
  /** «Усі · Вподобані · Дизлайкнуті»: three icon segments. */
  vote: 140,
  /** The view switch: one icon button. */
  group: 36,
  /** «Усі · Мої · Агент». */
  author: 152,
  /** The tile-size slider. */
  rowHeight: 240,
  /** The trash view's «Очистити кошик». */
  empty: 120,
} as const satisfies Record<string, number>;

/**
 * What the row measured of itself (px); a missing number falls back to `SLOT`. `widths` are the parts' own widths while they
 * stood in the row, `padding` the row's left and right padding together, `gap` the space between parts, `title` the name's
 * least width. A part never squeezes: it keeps its width or leaves the row.
 */
export interface ToolbarMeasure {
  widths?: Partial<Record<ToolbarControl | 'more', number>>;
  padding?: number;
  gap?: number;
  title?: number;
}

/** Where each control of the toolbar stands for one width: in the row, or in the «⋯» (each in the order of `controls`). */
export interface ToolbarSplit {
  inline: readonly ToolbarControl[];
  more: readonly ToolbarControl[];
}

/**
 * Which of `controls` stay in the row and which go into the «⋯» at a toolbar `width` (px, padding box): while the controls
 * do not fit beside the name's least width, they leave in `LEAVING_ORDER` — the row height, the author
 * filter, the grouping switch, the vote filter — and the «⋯» takes its own room once any has left. The sizes are `measure`'s (what the row
 * measured of itself). Decided by the width alone, never by the device (ui-look). On the phone's width (`phone`) every control but the
 * trash's «Очистити кошик» is in the «⋯» at every width, so the name has the row (a name that gets shorter on a wider phone reads as a bug).
 */
export function splitToolbar(
  width: number,
  controls: readonly ToolbarControl[],
  measure: ToolbarMeasure = {},
  phone = false,
): ToolbarSplit {
  if (phone) {
    return {
      inline: controls.filter((control) => control === 'empty'),
      more: controls.filter((control) => control !== 'empty'),
    };
  }
  const { widths = {}, padding = SLOT.padding, gap = SLOT.gap, title = SLOT.title } = measure;
  const inline = new Set(controls);
  const needs = (): number => {
    let sum = padding + title;
    for (const control of inline) {
      sum += gap + (widths[control] ?? SLOT[control]);
    }
    return inline.size < controls.length ? sum + gap + (widths.more ?? SLOT.more) : sum;
  };
  for (const control of LEAVING_ORDER) {
    if (needs() <= width) {
      break;
    }
    inline.delete(control);
  }
  return {
    inline: controls.filter((control) => inline.has(control)),
    more: controls.filter((control) => !inline.has(control)),
  };
}
