import { STANDARD_PROMPT_PROFILE } from '@onart/contracts';
import { defineStore } from 'pinia';
import { ref } from 'vue';

import type { PromptProfileId } from '@onart/contracts';

/**
 * The six places a prompt reaches a model that the «Промти» section lists, in order: the assistant's three modes (a new prompt, an edit of the
 * prompt, the description of a frame), then the three kinds of an area (take the object away, redraw it right, redraw it sharper), each of which
 * has the assistant's text and the ready text for the model, by its switch.
 */
export const PROMPT_PLACES = ['create', 'edit', 'describe', 'remove', 'fix', 'detail'] as const;
/** One place of the «Промти» section. */
export type PromptPlace = (typeof PROMPT_PLACES)[number];

/**
 * What the «Промти» section has picked: the place at its head and the profile whose texts it shows (UI state, Pinia). The section is closed and
 * opened with the settings window, so the pick lives here for the window's life only (nothing is written to storage).
 */
export const usePromptsPick = defineStore('prompts-pick', () => {
  const place = ref<PromptPlace>('create');
  const profile = ref<PromptProfileId>(STANDARD_PROMPT_PROFILE);
  return { place, profile };
});
