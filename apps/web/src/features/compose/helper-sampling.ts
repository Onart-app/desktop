import { canBeAssistant, LLM_SAMPLING_DEFAULTS } from '@onart/contracts';

import { computed, watch } from 'vue';

import { SLIDER_ROWS, useLlmInstalled } from '../../entities/llm/index.ts';
import { useSettings } from '../../entities/settings/index.ts';
import { useDraftStore } from './draft-store.ts';

import type { SamplingKey } from '../../entities/llm/index.ts';
import type { PromptSampling } from '@onart/contracts';
import type { ComputedRef } from 'vue';

/** What the panel's «Асистент» tab reads and does. */
export interface HelperSampling {
  /**
   * The values the sliders rest on, and what a reset returns to: the studio-run model that answers ✦ now (the «Асистент» section's
   * pick) has its effective ones; another server has its temperature setting and llama.cpp's own defaults for the rest. Undefined
   * when nothing answers.
   */
  base: ComputedRef<Record<SamplingKey, number> | undefined>;
  /** The value on show for `key`: the user's own in the draft, else the base one. */
  valueOf: (key: SamplingKey) => number;
  /** Puts `value` into the draft; the base value drops the key, so a call carries only what the user moved. */
  set: (key: SamplingKey, value: number) => void;
}

/**
 * The helper's five sampling values as the panel's «Асистент» tab edits them («Детальніше»): the active
 * helper model's effective values from «Асистент» (`settings.get` + `llm.installed`) are the notch and the reset; what the user moves
 * lives in the draft (`helperSampling`) and rides the next helper call, stored nowhere. Another helper model makes the draft's
 * values stale, so they are dropped when the model changes. Call it once, from something always mounted (`c-more-section`, which
 * hands the result to the tab).
 */
export function useHelperSampling(): HelperSampling {
  const draft = useDraftStore();
  const settings = useSettings();
  const installed = useLlmInstalled();

  const model = computed(() => {
    const llm = settings.data.value?.llm;
    const active = llm?.local?.active;
    return llm?.source !== 'studio' || active === undefined
      ? undefined
      : installed.data.value?.models.find((one) => one.id === active && canBeAssistant(one));
  });
  const base = computed(() => {
    const llm = settings.data.value?.llm;
    if (model.value !== undefined) {
      return model.value.effective;
    }
    return llm?.source === 'external'
      ? { ...LLM_SAMPLING_DEFAULTS, temperature: llm.temperature }
      : undefined;
  });
  watch(
    () => model.value?.id ?? settings.data.value?.llm.source,
    () => {
      draft.helperSampling = {};
    },
  );

  return {
    base,
    valueOf: (key) => draft.helperSampling[key] ?? base.value?.[key] ?? 0,
    set: (key, value) => {
      const rest = Object.fromEntries(
        Object.entries(draft.helperSampling).filter(([one]) => one !== key),
      ) as PromptSampling;
      draft.helperSampling =
        base.value === undefined || value === base.value[key] ? rest : { ...rest, [key]: value };
    },
  };
}

/**
 * The names, as the sliders spell them, of the helper values the draft carries (they depart from the helper model's own):
 * the head of «Детальніше» and ✦'s tooltip say them, so a closed section does not hide why a prompt reads differently.
 */
export function helperDepartedOf(
  draft: Pick<ReturnType<typeof useDraftStore>, 'helperSampling'>,
): string[] {
  return SLIDER_ROWS.flat()
    .filter((one) => draft.helperSampling[one.key] !== undefined)
    .map((one) => one.label);
}
