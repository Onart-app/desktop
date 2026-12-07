<script setup lang="ts">
import { ref } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { canCopyText } from '../../../shared/lib/index.ts';
import { CIconButton, CTooltip, copyWithToast } from '../../../shared/ui/index.ts';
import { codePieces } from '../agent-view.ts';

import type { Snippet } from '../agent-view.ts';

/**
 * `<c-agent-snippet :snippet="snippet" />` — one block to copy: the caption over the mono text, `copy` in the cell's one trailing
 * slot on the text's first line. The «Підключити» group draws one for each block of the way in view, the first-run agents screen
 * one for each side of the CLI. `off` is a block that points at a server which is not running: its caption and text sit in the tertiary
 * tone and the text's tooltip says the server is off; the copy button stays, so the block can still be taken. The parent places it.
 */
defineProps<{ snippet: Snippet; off?: boolean }>();
// a page with no clipboard cannot copy the block: no button
const canCopy = canCopyText();
const code = ref<HTMLElement | null>(null);
</script>

<template>
  <div
    class="c-agent-snippet"
    :class="{ 'c-agent-snippet_off': off }"
    :data-testid="`agent-snippet-${snippet.id}`"
  >
    <span class="c-agent-snippet__caption">{{ snippet.label }}</span>
    <code ref="code" class="c-agent-snippet__code" data-testid="agent-snippet-text"
      ><span
        v-for="(piece, i) in codePieces(snippet.text)"
        :key="i"
        :class="{ 'c-agent-snippet__word': !piece.space }"
        >{{ piece.text }}</span
      ></code
    >
    <c-tooltip :target="code" :text="off ? w().web.widgets.cSettingsAgent.mcp.off : ''" />
    <span class="c-agent-snippet__trailing">
      <c-icon-button
        v-if="canCopy"
        icon="copy"
        :label="w().common.copy"
        data-testid="agent-snippet-copy"
        @click="() => void copyWithToast(snippet.text)"
      />
    </span>
  </div>
</template>

<style lang="sass" scoped>
// a block: the caption over the mono text, `copy` in the one trailing slot on the text's first line
.c-agent-snippet
  +cell
  user-select: text
  +still

// a long label (the file a config goes in) wraps, never reaching past the edge
.c-agent-snippet__caption
  +cell(label)
  min-width: 0
  white-space: normal
  overflow-wrap: anywhere

// the one mono style (`+code`); lines break at spaces only
.c-agent-snippet__code
  grid-area: value
  min-width: 0
  white-space: pre-wrap
  +code

// a block of a server that is off: the caption and the text one tone down (a state lives in the tone and the tooltip)
.c-agent-snippet_off .c-agent-snippet__caption,
.c-agent-snippet_off .c-agent-snippet__code
  +tone(3)

// a word is not broken: it is a box that wraps whole (and only a word wider than the line breaks inside)
.c-agent-snippet__word
  display: inline-block
  max-width: 100%
  vertical-align: top

// the one 32 px slot, centred on the text's first line (20 px: the button hangs over each side)
.c-agent-snippet__trailing
  +cell-button-slot
  align-self: start
</style>
