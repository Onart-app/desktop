<script setup lang="ts">
import { w } from '../../../../shared/i18n/index.ts';
import { PHONE_QUERY, useMediaQuery, VERSION_MARK_WORDS } from '../../../../shared/lib/index.ts';
import { CDivider, CHubMark, CIconButton, pressedIcon } from '../../../../shared/ui/index.ts';
import CMemoryBlock from '../c-memory-block/index.vue';
import CMemoryWeight from '../c-memory-weight/index.vue';

import type { EnginePanel } from '../../../../entities/memory/index.ts';

/**
 * `<c-memory-engine :panel :kind @act @settings />` — an engine's row in the memory window's group «Рушії» («Дифузія», or with `kind` language «Мова»: llama.cpp's, whose panel has no button): a `c-memory-block`, the
 * shape of every block of the window. The row's name, one short line under it (the engine and its version, «ComfyUI 0.40.0»; no memory figures and no word for running or stopped, the button says it; set off by
 * hairlines as a row's line 2 is; the files it holds that the studio did not load follow as «+ 6,9GB сторонніх», their names only in that
 * mark's tooltip), and at the right one icon button, play or stop (the filled glyphs at `icon-lg`, white, on no fill at rest and the hover fill of every icon button under the pointer; the tile's 40 px button, `size(memory-btn)`), held in every state: a state that cannot act shows it refused, the reason
 * its tooltip's second line (ui-look); another device gets no button. After an exit that left frames waiting the icon is the alert, the line says what ended
 * the engine (the count of waiting frames is its tooltip); the way out, «Потрібне в памʼять», is the window's foot, not this row.
 * The bar travels while the engine starts or stops. The parent runs the acts.
 */
const { kind = 'engine' } = defineProps<{
  panel: EnginePanel;
  /** The row: `engine` is the diffusion engine's (ComfyUI), `language` llama.cpp's; its test ids follow it. */
  kind?: 'engine' | 'language';
}>();
const emit = defineEmits<{ act: []; settings: [] }>();
const testid = `memory-${kind}`;
/** The glyph and signal of each mark by the version: the check of «Локальний рушій» for the latest, the engine-update glyph for a newer one. */
const MARK_LOOK = {
  latest: { icon: 'check', tone: 'ok' },
  update: { icon: 'engine-update', tone: 'warn' },
} as const;
const phone = useMediaQuery(PHONE_QUERY);
</script>

<template>
  <c-memory-block
    data-memory-row
    :data-testid="testid"
    :icon="panel.icon"
    :danger="panel.danger"
    :title="panel.title"
    :bar="panel.bar"
    :label="panel.title"
    :tip="panel.tip"
    :link="null"
  >
    <template #act>
      <c-icon-button
        icon="settings"
        :label="w().web.widgets.cTopBar.memory.settings"
        :data-testid="kind === 'engine' ? 'memory-settings' : `${testid}-settings`"
        @click="emit('settings')"
      />
      <c-icon-button
        v-if="panel.button !== null"
        class="c-memory-engine__act"
        :icon="pressedIcon(panel.button.icon)"
        :label="panel.button.label"
        :reason="panel.button.reason ?? undefined"
        :busy="panel.button.busy"
        data-memory-action
        :data-testid="`${testid}-act`"
        @click="emit('act')"
      />
    </template>
    <template #desc>
      <span
        class="c-memory-engine__line"
        :class="{ 'c-memory-engine__line_tertiary': panel.tone === 'tertiary' }"
        :data-testid="`${testid}-line`"
      >
        <template v-for="(fact, at) in panel.facts" :key="fact">
          <c-divider v-if="at > 0" variant="vertical" />
          <c-memory-weight
            v-if="at === 0 && panel.exitTip !== null && !phone"
            class="c-memory-engine__fact"
            :text="fact"
            :tip="panel.exitTip"
          />
          <span v-else class="c-memory-engine__fact">{{ fact }}</span>
          <c-hub-mark
            v-if="at === 0 && panel.mark !== null"
            class="c-memory-engine__mark"
            :icon="MARK_LOOK[panel.mark].icon"
            :tone="MARK_LOOK[panel.mark].tone"
            :label="VERSION_MARK_WORDS[panel.mark]"
            :data-testid="`${testid}-mark`"
          />
        </template>
        <template v-if="panel.foreign !== null">
          <c-divider v-if="panel.facts.length > 0" variant="vertical" />
          <c-memory-weight
            class="c-memory-engine__foreign"
            :text="panel.foreign.text"
            :tip="phone ? '' : panel.foreign.tip"
            :data-testid="`${testid}-foreign`"
          />
        </template>
      </span>
    </template>
  </c-memory-block>
</template>

<style lang="sass" scoped>
// the start / stop button: the filled glyph, larger and white (a refused one keeps the disabled ink the button gives it)
.c-memory-engine__act:not([aria-disabled='true'])
  +tone(1, icon)

.c-memory-engine__act :deep(.c-icon)
  width: size(icon-lg)
  height: size(icon-lg)

// the facts share line 2 as a row's figures do: whole, set off by hairlines, the foreign mark cut to «…» when the line is short
.c-memory-engine__line
  display: flex
  align-items: baseline
  gap: space(2)
  min-width: 0
  overflow: hidden

.c-memory-engine__line_tertiary
  +tone(3)

.c-memory-engine__fact
  flex: none

// the version's mark stands by the version, one gap from it; it is as tall as the line's text, so the line grows by nothing, and its glyph (taller than the line) is centred on the line's box
.c-memory-engine__mark
  display: inline-flex
  flex: none
  align-items: center
  align-self: center
  height: lh(1)

.c-memory-engine__foreign
  flex: 0 1 auto
  min-width: 0
  +truncate
</style>
