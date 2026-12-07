<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { useCardVersions } from '../../../entities/frame/index.ts';
import { shortcutKeys } from '../../../shared/lib/index.ts';
import { CDivider } from '../../../shared/ui/index.ts';
import CPreviewBlock from '../c-preview-block/index.vue';
import CPreviewComment from '../c-preview-comment/index.vue';
import CPreviewMeta from '../c-preview-meta/index.vue';

import type { TextBlock } from '../c-preview-block/index.vue';
import type { InfoNames } from '../../../entities/frame/index.ts';
import type { Frame, FrameId } from '@onart/contracts';

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

/** The shortcut of the prompt's copy icon, kept out of the template. */
const COPY_PROMPT_KEYS = shortcutKeys('frame.copy-prompt');

/**
 * The preview's info panel: the user's comment (`commentSave` and `commentRemove` go up, the
 * parent talks to the studio), the prompt as typed, the style (a frame made with one), what the model got when that differs,
 * the negative, then the parameters (model, seed, profile, size, cfg, steps, LoRA, the
 * turn, references), the blocks divided by inset hairlines. Every value has a copy icon at the right
 * edge: a prompt block keeps its icon on view, a parameter row shows it while hovered or focused (and
 * always on a touch screen); `copy` carries what the user asked for, and the parent puts it on the
 * clipboard. An empty value reads «немає» and has no icon. The negative has no block when the frame has none. Under all
 * the parameters stands nothing: «Копіювати параметри» is an icon of the action row.
 * A frame with references or a parent (a detail, a 2048, a cutout) ends the rows with the «Референси» circles (`open` picks
 * the parent, `viewRefs` a reference). In the trash (`trash`) the comment field is
 * not drawn (a trashed frame is not edited). An imported picture has the comment and then only its file facts
 * (file, size, byte size, turn): no prompt, sent or negative block and no parameters.
 */
const props = withDefaults(
  defineProps<{
    frame: Frame;
    /** Display names the model list gave, instead of ids. */
    names: InfoNames;
    /** The frame is in the trash: its comment cannot be edited, so the field is not drawn. */
    trash?: boolean;
  }>(),
  { trash: false },
);
// a version that is not its card's main reads the comment the main holds
const card = useCardVersions(() => props.frame);
const marked = card.marked;
const emit = defineEmits<{
  /** `what` names the value for the toast («промт»), `value` is the text to copy. */
  copy: [what: string, value: string];
  /** A frame was picked: the base, or a version of the card's history that is main already. */
  open: [id: FrameId];
  /** A reference was picked: the ids of the references that can be shown and the index of this one. */
  viewRefs: [ids: FrameId[], index: number];
  /** The comment field has a text to save (trimmed). */
  commentSave: [text: string];
  /** The comment is to be deleted. */
  commentRemove: [];
}>();

// an imported picture has no prompt: only its comment and its file facts are drawn
const blocks = computed<TextBlock[]>(() => {
  if (props.frame.origin === 'imported') {
    return [];
  }
  const { prompt, promptResolved, negative, style } = props.frame;
  const list: TextBlock[] = [
    {
      key: 'prompt',
      label: t().block.prompt,
      copyLabel: t().block.promptCopy,
      text: prompt,
      empty: false,
      quiet: false,
      kbd: COPY_PROMPT_KEYS,
    },
  ];
  // the style rides apart from the subject; no style, no block
  if (style !== undefined) {
    list.push({
      key: 'style',
      label: t().block.style,
      copyLabel: t().block.styleCopy,
      text: style,
      empty: false,
      quiet: false,
    });
  }
  if (promptResolved !== prompt) {
    list.push({
      key: 'sent',
      label: t().block.sent,
      copyLabel: t().block.sentCopy,
      text: promptResolved,
      empty: false,
      quiet: true,
    });
  }
  // no negative: no block
  if (negative !== '') {
    list.push({
      key: 'negative',
      label: t().block.negative,
      copyLabel: t().block.negativeCopy,
      text: negative,
      empty: false,
      quiet: true,
    });
  }
  return list;
});
</script>

<template>
  <div class="c-preview-info">
    <template v-if="!trash">
      <c-preview-comment
        :frame-id="frame.id"
        :saved="marked?.comment ?? null"
        @save="(text) => emit('commentSave', text)"
        @remove="emit('commentRemove')"
      />
      <c-divider class="c-preview-info__sep" />
    </template>
    <template v-for="(block, i) in blocks" :key="block.key">
      <c-divider v-if="i > 0" class="c-preview-info__sep" />
      <c-preview-block
        :block="block"
        :data-testid="`preview-${block.key}`"
        @copy="(what, value) => emit('copy', what, value)"
      />
    </template>
    <c-divider v-if="blocks.length > 0" class="c-preview-info__sep" />
    <c-preview-meta
      :frame="frame"
      :names="names"
      @copy="(what, value) => emit('copy', what, value)"
      @open="(id) => emit('open', id)"
      @view-refs="(ids, index) => emit('viewRefs', ids, index)"
    />
  </div>
</template>

<style lang="sass" scoped>
.c-preview-info__sep
  margin: space(3) 0
</style>
