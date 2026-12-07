/** A value a file's header recommends, with the `key: value` that states it. */
export interface HeaderValue {
  readonly value: number;
  readonly line: string;
}

/** What a safetensors header recommends for drawing with the file. */
export interface HeaderRecommended {
  readonly strength?: HeaderValue;
  readonly steps?: HeaderValue;
}

/** The most steps a header's `steps` may hold and still read as an inference value: a training run counts thousands. */
const INFERENCE_STEPS_MAX = 100;

/** A header number, or `undefined` for a blank or a word. */
const numberOf = (text: string | undefined): number | undefined => {
  const trimmed = text?.trim();
  const value = trimmed === undefined || trimmed === '' ? Number.NaN : Number(trimmed);
  return Number.isFinite(value) ? value : undefined;
};

/** Whether the header carries a training record (kohya writes `ss_*`): its plain keys then describe the training, not the use. */
const hasTrainingRecord = (metadata: Readonly<Record<string, string>>): boolean =>
  Object.keys(metadata).some((key) => key.startsWith('ss_'));

/**
 * What a file's header recommends for drawing: `recommended_strength`, and `steps` only when it is an inference
 * value (a whole number up to {@link INFERENCE_STEPS_MAX} in a header with no training record). Nothing else counts: a training
 * record (`ss_*`), `modelspec.resolution` and `max_pixels` are never recommendations.
 */
export function headerRecommended(metadata: Readonly<Record<string, string>>): HeaderRecommended {
  const strength = numberOf(metadata.recommended_strength);
  const steps = numberOf(metadata.steps);
  const inference =
    steps !== undefined &&
    Number.isInteger(steps) &&
    steps > 0 &&
    steps <= INFERENCE_STEPS_MAX &&
    !hasTrainingRecord(metadata);
  return {
    ...(strength === undefined
      ? {}
      : {
          strength: {
            value: strength,
            line: `recommended_strength: ${String(metadata.recommended_strength).trim()}`,
          },
        }),
    ...(inference
      ? { steps: { value: steps, line: `steps: ${String(metadata.steps).trim()}` } }
      : {}),
  };
}
