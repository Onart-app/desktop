<script setup lang="ts">
import { frameActionWords } from '../../../features/frame-actions/index.ts';
import { CIconButton } from '../../../shared/ui/index.ts';

/** The frame menu's «Правити ділянку» with its icon and key, so the button and the menu never differ. */
const words = () => frameActionWords('inpaint');

/**
 * `<c-preview-area-button :pressed :reason :scrim :keyed @click />` — «Правити ділянку» over the picture, at its top-right: the PC stage's
 * `corner` and the phone's `edit` slot draw this one button. It is pressed while the area mode is on (a press then leaves it); `reason` is
 * why the mode is refused here (the button then answers with it in its tooltip), `scrim` the fill of a button over a zoomed picture, `keyed`
 * the key in the tooltip (the PC's). The owner decides what a press does.
 */
defineProps<{
  /** The area mode is on. */
  pressed: boolean;
  /** Why the mode is refused for this frame, or nothing. */
  reason?: string | undefined;
  /** The button takes the scrim fill (over a zoomed picture, and always on the phone). */
  scrim?: boolean;
  /** The tooltip shows the key (Shift+E): the PC's. */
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
    data-testid="preview-edit-area"
  />
</template>
