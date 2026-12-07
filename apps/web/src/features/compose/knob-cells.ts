import { knobsOfMode, sameKnobValue } from '@onart/contracts';

import { knobWord } from '../../shared/lib/index.ts';

import type {
  KnobValue,
  KnobValues,
  ModelInfo,
  ModelKnobInfo,
  ModelModeInfo,
} from '@onart/contracts';

/**
 * One control of a model's own knob: the knob as `models.list` gives it, the label the panel calls it by, and the value on
 * show (the user's, else the knob's effective default).
 */
export interface KnobCell {
  readonly knob: ModelKnobInfo;
  readonly label: string;
  readonly value: KnobValue;
}

/** A row of the knobs' block: two sliders side by side (an odd one spans), or one select or switch alone. */
export type KnobRow = readonly KnobCell[];

/**
 * The cells of the model's knobs in `info`'s order (the engine's «advanced» ones last), each with the value `params` gives it. With a
 * `mode` only the knobs that mode has: a value held for one it lacks stays in `params` and comes back with a mode that has it.
 */
export function knobCellsOf(
  info: Pick<ModelInfo, 'knobs'>,
  params: Readonly<KnobValues>,
  mode?: Pick<ModelModeInfo, 'knobs'>,
): KnobCell[] {
  return knobsOfMode(info, mode).map((knob) => ({
    knob,
    label: knobWord(knob.name),
    value: params[knob.name] ?? knob.default,
  }));
}

/** The cells in rows: sliders two per row in order, a select or a switch a row of its own (it ends the pair before it). */
export function knobRowsOf(cells: readonly KnobCell[]): KnobRow[] {
  const rows: KnobCell[][] = [];
  for (const cell of cells) {
    const last = rows.at(-1);
    if (cell.knob.kind === 'number' && last?.length === 1 && last[0]?.knob.kind === 'number') {
      last.push(cell);
    } else {
      rows.push([cell]);
    }
  }
  return rows;
}

/**
 * `params` with `name` set to `value`: a value that equals the knob's effective default is no departure and leaves the record, so an
 * untouched model has `{}` and the request carries nothing.
 */
export function withKnob(
  params: Readonly<KnobValues>,
  knob: ModelKnobInfo,
  value: KnobValue,
): KnobValues {
  const rest = Object.fromEntries(Object.entries(params).filter(([name]) => name !== knob.name));
  return sameKnobValue(knob, value, knob.default) ? rest : { ...rest, [knob.name]: value };
}

/** The words of the knobs that depart from the model's own, for «Детальніше»'s head («Змінено: …»). */
export const departedKnobs = (
  info: Pick<ModelInfo, 'knobs'>,
  params: Readonly<KnobValues>,
  mode?: Pick<ModelModeInfo, 'knobs'>,
): string[] =>
  knobCellsOf(info, params, mode)
    .filter(({ knob, value }) => !sameKnobValue(knob, value, knob.default))
    .map(({ label }) => label);
