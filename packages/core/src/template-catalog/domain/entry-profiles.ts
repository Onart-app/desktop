/**
 * The three built-in profiles of a catalog entry: their sizes from the template's native size and their steps by the one rule every
 * entry follows (`builtInProfileSteps`), within the model's steps range.
 */
import { builtInProfileSteps, largestAreaSide } from '@onart/contracts';

import type { Bound } from './bind.ts';
import type { Review } from './review.ts';
import type { Manifest } from '@onart/contracts';

const roundTo = (value: number, grid: number): number =>
  Math.max(grid, Math.round(value / grid) * grid);

/**
 * The three profiles from the template's native size: sketch ¾, standard native, detail the largest area side the limits allow
 * (`largestAreaSide`: the longest side, or the side of the square of the most pixels) rounded down to the grid, never below the
 * native size.
 */
export function profilesOf(
  native: number,
  steps: number,
  limits: Review['limits'],
): Record<'sketch' | 'standard' | 'detail', { label: string; longSide: number; steps: number }> {
  const grid = limits.multipleOf;
  const detail = Math.floor(largestAreaSide(limits) / grid) * grid;
  return {
    sketch: { label: 'Sketch', longSide: roundTo(native * 0.75, grid), steps },
    standard: { label: 'Standard', longSide: native, steps },
    detail: { label: 'Detail', longSide: Math.max(native, detail), steps },
  };
}

/** The steps range: a distilled model's count alone, a template with no step count to write (fixed sigmas) its own one step, else the reviewed range. */
export function stepsRangeOf({
  review,
  bound,
}: {
  readonly review: Pick<Review, 'distilled' | 'advanced'>;
  readonly bound: Pick<Bound, 'proposal' | 'bindings'>;
}): [number, number] {
  const { distilled } = review;
  if (distilled !== undefined) {
    return [distilled.steps, distilled.steps];
  }
  const { proposal, bindings } = bound;
  return bindings.steps === undefined
    ? [proposal.steps, proposal.steps]
    : [review.advanced.steps[0], review.advanced.steps[1]];
}

/** The three profiles with their steps from the one rule (`builtInProfileSteps`): the default steps are «Стандарт», the range is the model's. */
export function withRuleSteps(
  profiles: Manifest['profiles'],
  standard: number,
  range: readonly [number, number],
): Manifest['profiles'] {
  const steps = builtInProfileSteps(standard, { min: range[0], max: range[1] });
  return {
    ...profiles,
    sketch: { ...profiles.sketch, steps: steps.sketch },
    standard: { ...profiles.standard, steps: steps.standard },
    detail: { ...profiles.detail, steps: steps.detail },
  };
}
