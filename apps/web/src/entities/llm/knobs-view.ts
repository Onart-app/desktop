import {
  DEFAULT_LLM_TEMPERATURE,
  LLM_KNOB_KEYS,
  LLM_SAMPLING_DEFAULTS,
  LLM_SAMPLING_RANGES,
} from '@onart/contracts';

import { SLIDER_ROWS } from './params-view.ts';

import type { CheckLine } from './check-line.ts';
import type { LlmKnobKey, LlmSettings, LlmSettingsPatch } from '@onart/contracts';

/** One slider of the assistant's server page: a knob its server reported, with the range and step of the studio's table. */
export interface KnobRow {
  readonly key: LlmKnobKey;
  /** The label, the model card's own word for the knob. */
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  /** What the slider shows now: the stored value, else the reset value. */
  readonly value: number;
  /** Where a double-click puts the slider: the default the server reported for the knob, else the table's. */
  readonly reset: number;
}

/** The sliders of the model card, by knob: their labels are the words of the knobs here too. */
const SLIDERS = SLIDER_ROWS.flat();

/** The value a knob is reset to: the server's reported default, else llama.cpp's own (the temperature has the studio's). */
const resetOf = (key: LlmKnobKey, reported: number | undefined): number =>
  reported ?? (key === 'temperature' ? DEFAULT_LLM_TEMPERATURE : LLM_SAMPLING_DEFAULTS[key]);

/**
 * The knob rows of the assistant's server for the last check: one slider for each knob the server reported for the chosen model, in the
 * table's order; none before a check, after a failed one, or when the server reported none. A knob is never drawn that the server did not
 * report, whatever is stored.
 */
export function knobRows(line: CheckLine, saved: LlmSettings): KnobRow[] {
  if (line.kind !== 'ok') {
    return [];
  }
  const reported = new Map((line.knobs ?? []).map((knob) => [knob.key, knob.default]));
  return LLM_KNOB_KEYS.flatMap((key) => {
    const slider = SLIDERS.find((one) => one.key === key);
    if (slider === undefined || !reported.has(key)) {
      return [];
    }
    const reset = resetOf(key, reported.get(key));
    const stored = key === 'temperature' ? saved.temperature : saved.sampling?.[key];
    return [
      {
        key,
        label: slider.label,
        min: LLM_SAMPLING_RANGES[key].min,
        max: LLM_SAMPLING_RANGES[key].max,
        step: LLM_SAMPLING_RANGES[key].step,
        value: stored ?? reset,
        reset,
      },
    ];
  });
}

/**
 * The one patch a slider's value is sent as: the temperature as it is; any other knob joins the values set for the server `server` (its page's
 * own, named by its id so the values land on it whichever server the assistant runs on when the change arrives), and a value at the reset one
 * is forgotten instead, so the server's own default applies and nothing is sent that nobody moved.
 */
export function knobPatch(
  row: KnobRow,
  value: number,
  saved: LlmSettings,
  server: string,
): LlmSettingsPatch {
  if (row.key === 'temperature') {
    return { temperature: value };
  }
  const others = Object.fromEntries(
    Object.entries(saved.sampling ?? {}).filter(([key]) => key !== row.key),
  );
  const sampling = value === row.reset ? others : { ...others, [row.key]: value };
  return { serverSampling: { id: server, sampling } };
}
