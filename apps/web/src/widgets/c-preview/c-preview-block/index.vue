<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { canCopyText, matchesNow, TOUCH_QUERY, useMediaQuery } from '../../../shared/lib/index.ts';
import { CIconButton } from '../../../shared/ui/index.ts';
import type { Keycaps } from '../../../shared/lib/index.ts';

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

/** A text block of the info panel: the prompt, what the model got, the negative. */
export interface TextBlock {
  key: string;
  label: string;
  /** What the toast calls the value after a copy («промт»). */
  copyLabel: string;
  text: string;
  /** The value is empty: it reads «немає» and has no copy icon. */
  empty: boolean;
  /** A step down in tone (everything but the prompt). */
  quiet: boolean;
  /** The shortcut of the copy icon, when it has one. */
  kbd?: Keycaps;
}

/**
 * `<c-preview-block :block @copy />` — one text block of the preview's info panel: a small
 * label with its copy icon at the right edge (always on view; a finger has none), and the text under it, wrapped as typed (a tap on it copies it on a finger).
 */
const props = defineProps<{
  block: TextBlock;
}>();
const emit = defineEmits<{
  /** `what` names the value for the toast, `value` is the text to copy. */
  copy: [what: string, value: string];
}>();

/** This page has a clipboard: with none there is nothing to copy to, so no copy icon and no tap. */
const copyable = canCopyText();
/** A finger copies by a tap on the text, so it has no icon. */
const touch = useMediaQuery(TOUCH_QUERY);

/** On a finger a tap on the text copies it (a mouse selects the text there). */
function tapCopy(): void {
  if (copyable && !props.block.empty && matchesNow(TOUCH_QUERY)) {
    emit('copy', props.block.copyLabel, props.block.text);
  }
}
</script>

<template>
  <section class="c-preview-block">
    <div class="c-preview-block__line">
      <span class="c-preview-block__label">{{ block.label }}</span>
      <c-icon-button
        v-if="copyable && !touch && !block.empty"
        icon="copy"
        :label="t().copy.value(block.copyLabel)"
        :kbd="block.kbd"
        @click="emit('copy', block.copyLabel, block.text)"
      />
    </div>
    <p
      class="c-preview-block__text"
      :class="{
        'c-preview-block__text_quiet': block.quiet,
        'c-preview-block__text_none': block.empty,
      }"
      @click="tapCopy"
    >
      {{ block.text }}
    </p>
  </section>
</template>

<style lang="sass" scoped>
.c-preview-block__line
  display: flex
  align-items: center
  justify-content: space-between
  min-height: size(icon-btn)

.c-preview-block__label
  +text(label)

.c-preview-block__text
  +text(body)
  overflow-wrap: anywhere
  white-space: pre-wrap

.c-preview-block__text_quiet
  +text(body, 2)

.c-preview-block__text_none
  +tone(3)
</style>
