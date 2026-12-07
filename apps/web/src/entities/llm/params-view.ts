import { LLM_SAMPLING_RANGES } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';

import type { LlmContext, LlmProfileId } from '@onart/contracts';

/** A sampling value the card's sliders edit, keyed as in `LlmParams` / `LlmModelOverrides`. */
export type SamplingKey = 'temperature' | 'topP' | 'topK' | 'minP' | 'presencePenalty';

/** One slider of the «Параметри» tab: its key, label and range. */
export interface SamplingSlider {
  key: SamplingKey;
  label: string;
  min: number;
  max: number;
  step: number;
}

/** A slider whose label is read at each access, so the rows kept at module scope follow the language. */
const slider = (key: SamplingKey, label: () => string): SamplingSlider => ({
  key,
  get label() {
    return label();
  },
  ...LLM_SAMPLING_RANGES[key],
});

/** The tab's slider rows: «Температура | Top-p», «Top-k | Min-p», then «Повтори» spanning the row. */
export const SLIDER_ROWS: readonly (readonly SamplingSlider[])[] = [
  [
    slider('temperature', () => w().web.entities.llm.params.temperature),
    slider('topP', () => 'Top-p'),
  ],
  [slider('topK', () => 'Top-k'), slider('minP', () => 'Min-p')],
  [slider('presencePenalty', () => w().web.entities.llm.params.repeats)],
];

/** The family a profile belongs to, as the label-line note names it. */
const FAMILIES: Readonly<Record<LlmProfileId, string>> = {
  qwen35: 'Qwen3.5',
  gemma4: 'Gemma 4',
  ministral3: 'Ministral 3',
  general: '',
};

/** The note on the first slider row's label line: «Рекомендовані для Qwen3.5» or, for a model of no known family, «Рекомендовані — загальні». */
export function profileNote(profile: LlmProfileId): string {
  const family = FAMILIES[profile];
  const t = w().web.entities.llm.params;
  return family === '' ? t.recommendedGeneral : t.recommendedFor(family);
}

/** Tokens in one «k» of the context slider: 8192 is «8k» (`optionWord`). */
const TOKENS_PER_K = 1024;

/**
 * The «Контекст» slider of a model: it rests only on the sizes the card offers (`LlmInstalled.contexts`: 4k doubling up to the model's own
 * length, those that do not fit this PC left out), the value being thousands of tokens.
 */
export function contextSlider(contexts: readonly number[]) {
  const stops = contexts.map((tokens) => tokens / TOKENS_PER_K);
  return {
    spec: {
      label: w().web.entities.llm.fields.context,
      min: stops[0] ?? 0,
      max: stops.at(-1) ?? 0,
      step: 1,
    },
    stops,
    unit: 'k',
  } as const;
}

/** The slider's value for a context: thousands of tokens. */
export const contextToK = (tokens: LlmContext): number => tokens / TOKENS_PER_K;

/** The context a slider value names among the sizes on offer, or null for a value that is not one of them. */
export function contextOfK(value: number, contexts: readonly number[]): LlmContext | null {
  return contexts.find((tokens) => tokens / TOKENS_PER_K === value) ?? null;
}
