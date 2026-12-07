import { w } from '../../shared/i18n/index.ts';
import { frameInfoRows, importedRows } from './frame-info.ts';

import type { InfoNames } from '../../entities/frame/index.ts';
import type { InfoRow } from './frame-info.ts';
import type { Frame } from '@onart/contracts';

/** One line of the comparison's parameters: the same row of both frames, and whether they say different things. */
export interface CompareRow {
  key: string;
  label: string;
  /** A's row; `undefined` when A has no such row (an imported picture has no model). */
  a: InfoRow | undefined;
  /** B's row. */
  b: InfoRow | undefined;
  /** The two differ: the row is drawn bright; an equal one dim. */
  differs: boolean;
}

/** The row that carries a time: two frames are never made in the same minute, so only its first part (who made it) is compared. */
const TURN_KEY = 'turn';

/** What a row says, as one string: two rows with the same text are equal, whatever their layout; «Час» says who, not when. */
const said = (row: InfoRow | undefined): string | undefined =>
  row?.key === TURN_KEY ? row.values[0] : row?.values.join('\n');

/**
 * Sets the rows of two frames side by side: A's rows in A's order, then the rows only B has. A row one of them lacks differs;
 * so does one whose values do (the model, the seed, the turn …). One pure function the comparison panel and the phone's sheet share.
 */
export function compareInfoRows(a: readonly InfoRow[], b: readonly InfoRow[]): CompareRow[] {
  const ofB = new Map(b.map((row) => [row.key, row]));
  const keys = [...a.map((row) => row.key), ...b.map((row) => row.key)].filter(
    (key, index, all) => all.indexOf(key) === index,
  );
  return keys.map((key) => {
    const rowA = a.find((row) => row.key === key);
    const rowB = ofB.get(key);
    return {
      key,
      label: (rowA ?? rowB)?.label ?? key,
      a: rowA,
      b: rowB,
      differs: said(rowA) !== said(rowB),
    };
  });
}

/** The prompt, the style and the negative as rows (a generated frame only; no style or negative, no row, as in the info panel). */
function promptRows(frame: Frame): InfoRow[] {
  if (frame.origin === 'imported') {
    return [];
  }
  const row = (key: string, label: string, value: string): InfoRow => ({
    key,
    label,
    values: [value],
    layout: 'stack',
    copy: value,
  });
  return [
    row('prompt', w().web.widgets.cPreview.block.prompt, frame.prompt),
    ...(frame.style === undefined
      ? []
      : [row('style', w().web.widgets.cPreview.block.style, frame.style)]),
    ...(frame.negative === ''
      ? []
      : [row('negative', w().web.widgets.cPreview.block.negative, frame.negative)]),
  ];
}

/** A frame's rows in the comparison: its prompt (and negative), then the parameters of the info panel. */
export function frameCompareRows(frame: Frame, names: InfoNames): InfoRow[] {
  return [
    ...promptRows(frame),
    ...(frame.origin === 'imported' ? importedRows(frame) : frameInfoRows(frame, names)),
  ];
}
