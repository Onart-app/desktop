<script setup lang="ts">
import { computed, ref } from 'vue';

import { useSettle } from '../../lib/index.ts';
import CIconButton from '../c-icon-button/index.vue';
import CTooltip from '../c-tooltip/index.vue';
import CIcon from '../icons/c-icon/index.vue';

/**
 * `<c-hub-action test-prefix="llm" action="download" label="Встановити Q6_K · 6,6GB" caption="6,6GB" @download @cancel />` — the download of a hub card, row or file line: one 32 px
 * button on the control fill whose caption is the size (12/600; «?» where the catalog does not know it) with the install icon 4 px after it; while it runs the same button with the percent and ×; once the file is here
 * «✓ size» with no fill (nothing to press: a state, not a button); with `null` the caption alone, as text. `caption` is the size, or the running word («у черзі», «42%», «не вдалося»). The parent places it; every state is 32 px tall, so a row has one
 * height whatever its download is doing. `hint` is the word's reason (a failed download), said before the label on hover. A button another device may not press while its right is off carries `refused` (the reason, as the tooltip's second line); `locked` is the same refusal for a download that needs a key or token that is not stored: the icon is a lock and `refused` names the key. A press within about 400 ms of a
 * change of `action` is dropped (`useSettle`): a double-click on the download button queues the file once and never cancels it. Test ids: `<test-prefix>-download`, `-cancel`, `-installed`, `-word` (the caption while a word runs), `-size` (the caption otherwise).
 */
const props = defineProps<{
  testPrefix: string;
  action: 'download' | 'cancel' | 'installed' | null;
  /** The button's accessible name and tooltip. */
  label: string;
  /** What the button says: the size, or the running word; empty draws the icon alone. */
  caption?: string | undefined;
  /** The caption is a running word («у черзі», «42%», «не вдалося»), not the size. */
  running?: boolean | undefined;
  /** The reason behind a running word (a failure), said before the label on hover. */
  hint?: string | undefined;
  /** Why the button is refused on this device (the right «Моделі» is off on the PC): it stays, dimmed, and the tooltip says why; a press does nothing. */
  refused?: string | undefined;
  /** The download needs a key that is not stored: the install icon is a lock (the key's name is `refused`, the tooltip's second line); a press does nothing. */
  locked?: boolean | undefined;
  /**
   * A download not yet started rests as its size alone (a file row; a file with no act is the size alone too): the install icon, with no fill until the pointer is on it, takes no room at rest
   * and slides in after the size where the host's pointer or focus is (the host's rule on `.c-hub-action__get`: its width, margin and opacity); on touch it is always there.
   */
  reveal?: boolean | undefined;
  /** The row around it has a long press of its own (a card's menu): a finger's long press on the check shows no hint. */
  noLongPress?: boolean | undefined;
}>();
const emit = defineEmits<{ download: []; cancel: [] }>();

const done = ref<HTMLElement | null>(null);
const text = computed(() => (props.caption === '' ? undefined : props.caption));
const captionId = computed(() => `${props.testPrefix}-${props.running === true ? 'word' : 'size'}`);
const tip = computed(() =>
  props.hint === undefined ? undefined : `${props.hint}. ${props.label}`,
);

// the button turns into × under the pointer: the second click of a double-click must not stop what the first started
const { settled } = useSettle(() => props.action);

function press(kind: 'download' | 'cancel'): void {
  if (props.refused !== undefined || !settled()) {
    return;
  }
  if (kind === 'download') {
    emit('download');
  } else {
    emit('cancel');
  }
}
</script>

<template>
  <span
    v-if="action === 'installed'"
    ref="done"
    class="c-hub-action"
    role="img"
    :aria-label="label"
    :data-testid="`${testPrefix}-installed`"
  >
    <c-icon name="check" />
    <span v-if="text !== undefined" class="c-hub-action__caption" :data-testid="captionId">{{
      text
    }}</span>
    <c-tooltip :target="done" :text="label" :no-long-press="noLongPress" />
  </span>
  <span
    v-else-if="reveal === true && running !== true && (action === 'download' || action === null)"
    class="c-hub-action c-hub-action_reveal"
  >
    <span class="c-hub-action__caption" :data-testid="captionId">{{ text }}</span>
    <c-icon-button
      v-if="action === 'download'"
      class="c-hub-action__get"
      :icon="locked === true ? 'lock' : 'install'"
      :label="label"
      :hint="tip"
      :reason="refused"
      :data-testid="`${testPrefix}-download`"
      @pointerdown.stop
      @click="press('download')"
    />
  </span>
  <c-icon-button
    v-else-if="action === 'download'"
    :icon="locked === true ? 'lock' : 'install'"
    filled
    :label="label"
    :hint="tip"
    :reason="refused"
    :caption="text"
    :caption-testid="captionId"
    :data-testid="`${testPrefix}-download`"
    @pointerdown.stop
    @click="press('download')"
  />
  <c-icon-button
    v-else-if="action === 'cancel'"
    icon="close"
    filled
    :label="label"
    :hint="tip"
    :reason="refused"
    :caption="text"
    :caption-testid="captionId"
    :data-testid="`${testPrefix}-cancel`"
    @pointerdown.stop
    @click="press('cancel')"
  />
  <span v-else-if="text !== undefined" class="c-hub-action c-hub-action_text">
    <span class="c-hub-action__caption" :data-testid="captionId">{{ text }}</span>
  </span>
</template>

<style lang="sass" scoped>
// the finished download and the bare caption hold the button's 32 px height, so a download that finishes moves no row: «✓ size» with no fill, the check 4 px before the size
.c-hub-action
  display: inline-flex
  flex: none
  align-items: center
  gap: space(1)
  height: size(icon-btn)
  padding-inline: exception(caption-lead) space(2)
  white-space: nowrap
  +tone(2)
  :deep(.c-icon)
    width: size(icon-mark)
    height: size(icon-mark)
    +tone(1, icon)

.c-hub-action__caption
  font-variant-numeric: tabular-nums
  +text(label, 2)

// a file row's download: the size, then the install icon 8 px after it. Where a pointer hovers, the icon has no room at rest (no width, no margin, no
// opacity) and the host gives it its width and margin when the pointer or the focus is on the row, so it slides in after the size; on touch it is always there
.c-hub-action_reveal
  gap: 0
  padding-inline: 0

.c-hub-action_reveal .c-hub-action__get
  margin-inline-start: space(2)
  +can-hover
    width: 0
    margin-inline-start: 0
    overflow: hidden
    opacity: 0
    pointer-events: none
    +transition(width, margin-inline-start, background-color, color, opacity)
</style>
