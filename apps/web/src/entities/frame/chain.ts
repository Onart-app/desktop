import { w } from '../../shared/i18n/index.ts';
import { sizeStep } from './frame-size.ts';
import { PROCEDURE_KINDS, VERSION_ICONS, VERSION_WORDS, versionKind } from './version-words.ts';

import type { Frame, ModelInfo } from '@onart/contracts';
import type { TipCell } from './frame-params.ts';
import type { PendingEntry } from './pending-entries.ts';
import type { VersionKind } from './version-words.ts';

/**
 * One step as a cell of the card: the act's icon and its word; an upscale's word is the size before and after it, in digits
 * («1024 → 4096»), which a plain word would only repeat. `before` is the picture the step was made from.
 */
function stepCell(
  kind: VersionKind,
  before: Pick<Frame, 'width' | 'height'>,
  after: Pick<Frame, 'width' | 'height'>,
): TipCell {
  return {
    icon: VERSION_ICONS[kind],
    value: kind === 'upscale' ? sizeStep(before, after) : VERSION_WORDS.kind[kind],
  };
}

/** The frames from the card's root to `frame` along `parentId`, oldest first; a parent the rows do not hold ends the walk there. */
function lineage(frame: Frame, rows: readonly Frame[]): Frame[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const line = [frame];
  const seen = new Set([frame.id]);
  let parent = frame.parentId === null ? undefined : byId.get(frame.parentId);
  while (parent !== undefined && !seen.has(parent.id)) {
    seen.add(parent.id);
    line.unshift(parent);
    parent = parent.parentId === null ? undefined : byId.get(parent.parentId);
  }
  return line;
}

/**
 * What was done to `frame` after its root (its generation or upload), oldest first: one cell a version on the line from the root to it,
 * read from the card's rows (`rows`: `frames.versions`, trashed and erased ones too). A frame nothing was done to has none. `models` is
 * what `models.list` answers (it tells a detail pass from a plain generation).
 */
export function chainOf(
  frame: Frame,
  rows: readonly Frame[],
  models: readonly ModelInfo[] = [],
): TipCell[] {
  const line = lineage(frame, rows);
  return line.slice(1).map((made, i) => stepCell(versionKind(made, models), line[i] ?? made, made));
}

/**
 * The step a procedure's job is making on `frame`'s card, the last cell of the chain and in work: an upscale says the size before and
 * the size core settled for it; none for a job that is no procedure (a new version of the card is not a step of this picture's chain).
 */
export function workCell(
  frame: Pick<Frame, 'width' | 'height'>,
  procedure: NonNullable<PendingEntry['procedure']>,
): TipCell | undefined {
  const kind = (PROCEDURE_KINDS as Readonly<Record<string, VersionKind>>)[procedure.mode];
  if (kind === undefined) {
    return undefined;
  }
  // an upscale whose size core has not settled says its act
  const unsized = kind === 'upscale' && procedure.size === undefined;
  const cell = stepCell(kind, frame, procedure.size ?? frame);
  return { ...cell, value: unsized ? w().common.upscale : cell.value, working: true };
}
