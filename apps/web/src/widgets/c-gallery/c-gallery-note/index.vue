<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { passesVote } from '@onart/contracts';

import { frameFileUrl } from '../../../shared/lib/index.ts';
import { CDivider, CIcon } from '../../../shared/ui/index.ts';
import CGalleryByline from '../c-gallery-byline/index.vue';

import type { FrameId, NoteSummary, VoteFilter } from '@onart/contracts';

/** The gallery's words, read while drawing. */
const t = () => w().web.widgets.cGallery;

/**
 * `<c-gallery-note :note :clamped :expanded @toggle @open />` — an agent's note (`onart post`) under
 * its group's tiles, or alone as a group of its own: the terminal icon and «Claude» with the time, the text
 * (its line breaks kept, six lines and then «Ще» when `clamped`, «Менше» once `expanded`), and a row of 48 px
 * thumbnails of the frames it names; a thumbnail opens that frame in the preview (`open`). A frame in the
 * trash shows as an empty square: its picture is not served; so does a frame the view's `vote` filter leaves out (a disliked one
 * under «Усі»), with a thumb-down in it. Under tiles (`ruled`) it starts with an inset hairline, which
 * tells a remark from a request; `pulse` washes it for a moment after the toast «Показати». The gallery draws a note at a height it worked out
 * from the text (`note-layout.ts`), so nothing here may add height of its own. The parent places it.
 */
const props = defineProps<{
  note: NoteSummary;
  /** The text is longer than the six lines shown at first (the gallery's estimate, `isClamped`). */
  clamped: boolean;
  /** «Ще» was pressed: all the text shows. */
  expanded: boolean;
  /** The note stands under tiles: a hairline divides it from them (`note-layout.ts` adds its height). */
  ruled?: boolean;
  /** A toast just pointed at the note: it washes briefly. */
  pulse?: boolean;
  /** The view's vote filter: a note frame it leaves out is drawn as a placeholder, like a trashed one. */
  vote?: VoteFilter | undefined;
}>();
const emit = defineEmits<{
  toggle: [];
  open: [id: FrameId];
}>();

/** Whether the note's frame opens from its thumbnail: active and passing the view's vote filter. */
const shown = (frame: NoteSummary['frames'][number]): boolean =>
  frame.status === 'active' && passesVote(frame.vote, props.vote);
</script>

<template>
  <article
    class="c-gallery-note"
    :class="{ 'c-gallery-note_pulse': pulse }"
    data-testid="note"
    :data-note-id="note.id"
  >
    <c-divider v-if="ruled" class="c-gallery-note__rule" />
    <header class="c-gallery-note__meta">
      <c-gallery-byline :author="note.author" :at="note.createdAt" />
    </header>
    <p
      class="c-gallery-note__text"
      :class="{ 'c-gallery-note__text_clamped': clamped && !expanded }"
      data-testid="note-text"
    >
      {{ note.message }}
    </p>
    <button
      v-if="clamped"
      class="c-gallery-note__more"
      type="button"
      :aria-expanded="expanded"
      @click="emit('toggle')"
    >
      {{ expanded ? t().note.less : t().note.more }}
    </button>
    <div v-if="note.frames.length > 0" class="c-gallery-note__thumbs">
      <template v-for="frame in note.frames" :key="frame.id">
        <button
          v-if="shown(frame)"
          class="c-gallery-note__thumb"
          type="button"
          :aria-label="t().note.openFrame"
          data-testid="note-thumb"
          @click="emit('open', frame.id)"
        >
          <img
            class="c-gallery-note__image"
            :src="frameFileUrl(frame.id, { w: 256 })"
            alt=""
            loading="lazy"
            decoding="async"
            draggable="false"
          />
        </button>
        <span v-else class="c-gallery-note__thumb c-gallery-note__thumb_gone" aria-hidden="true">
          <c-icon :name="frame.status === 'active' ? 'thumb-down' : 'trash'" />
        </span>
      </template>
    </div>
  </article>
</template>

<style lang="sass" scoped>
// the parts' heights are the flow's (`note-layout.ts`): the meta line, the gaps and the lines mirror lh(1), space(1),
// lh(2), space(2) and size(note-thumb); change them together
.c-gallery-note
  display: flex
  flex-direction: column
  min-width: 0
  height: 100%
  padding: 0 space(.5)
  overflow: hidden

.c-gallery-note_pulse
  +animate(c-note-pulse, pulse, 2)

// the hairline between a group's tiles and its note, flush with the block's edges; 12 px under it (`NOTE_RULE_GAP`)
.c-gallery-note__rule
  flex: none
  margin-inline: -(space(.5))
  margin-bottom: space(3)

.c-gallery-note__meta
  display: flex
  flex: none
  align-items: center
  gap: space(2)
  min-width: 0
  height: lh(1)
  margin-bottom: space(1)
  white-space: nowrap
  +text(label)

// the line breaks the agent wrote are kept
.c-gallery-note__text
  flex: none
  +text(body)
  overflow-wrap: anywhere
  white-space: pre-line

.c-gallery-note__text_clamped
  +line-clamp(6)

.c-gallery-note__more
  align-self: flex-start
  flex: none
  height: lh(2)
  margin-top: space(1)
  padding: 0
  +text(label, 2)
  +transition(color)
  &:focus-visible
    +tone(1)
  +can-hover
    &:hover
      +tone(1)

.c-gallery-note__thumbs
  display: flex
  flex: none
  flex-wrap: wrap
  gap: space(2)
  margin-top: space(2)

.c-gallery-note__thumb
  display: flex
  flex: none
  align-items: center
  justify-content: center
  width: size(note-thumb)
  height: size(note-thumb)
  overflow: hidden
  +squircle(sm)
  background: surface(panel)
  cursor: pointer
  +tone(3, icon)
  &:focus-visible
    +focus-ring

.c-gallery-note__thumb_gone
  cursor: default

.c-gallery-note__image
  display: block
  width: 100%
  height: 100%
  object-fit: cover
</style>
