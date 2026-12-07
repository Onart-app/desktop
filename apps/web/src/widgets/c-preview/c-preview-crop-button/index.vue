<script setup lang="ts">
import { frameActionWords } from '../../../features/frame-actions/index.ts';
import { CIconButton } from '../../../shared/ui/index.ts';

/** The frame menu's «Кадрувати…» with its icon, so the button and the menu never differ. */
const words = () => frameActionWords('crop');

/**
 * `<c-preview-crop-button :pressed :reason :scrim :keyed @click />` — «Кадрувати…» over the picture, at its top-right, left of «Правити
 * ділянку»: the PC stage's `corner` and the phone's `edit` slot draw it. It is pressed while the crop tool is on (a press then leaves it);
 * `reason` is why the tool is refused here (the button then answers with it in its tooltip), `scrim` the fill of a button over a zoomed
 * picture, `keyed` the key in the tooltip (the PC's; the row has none). The owner decides what a press does.
 */
defineProps<{
  /** The crop tool is on. */
  pressed: boolean;
  /** Why the tool is refused for this frame, or nothing. */
  reason?: string | undefined;
  /** The button takes the scrim fill (over a zoomed picture, and always on the phone). */
  scrim?: boolean;
  /** The tooltip shows the key, where the row has one: the PC's. */
  keyed?: boolean;
}>();
</script>

<template>
  <c-icon-button
    :icon="words().icon"
    :label="words().label"
    :kbd="keyed === true ? words().kbd : undefined"
    :pressed="pressed"
    :reason="reason"
    :scrim="scrim"
    data-testid="preview-crop"
  />
</template>
